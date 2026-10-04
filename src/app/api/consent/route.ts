import { NextResponse } from "next/server";
import { z } from "zod";
import { loadConsentState, setConsent, StrategyError } from "@/lib/intel/strategy-service";
import { AI_CONSENT_DISCLOSURE } from "@/lib/intel/consent";
import { requireApiUser } from "@/lib/auth/api-guard";
import { loadOwnedSite } from "@/lib/auth/session";
import { toSafeErrorMessage } from "@/lib/security/errors";

export const dynamic = "force-dynamic";

const BodySchema = z.object({
  siteId: z.string().min(1),
  granted: z.boolean(),
  email: z.string().email().max(320),
});

/**
 * Read the current consent state plus the wording needed to grant it.
 *
 * Was unauthenticated and unscoped. `POST` was the serious one: consent decides
 * whether a site's Search Console queries are sent to an AI provider, so any
 * caller could have **granted** consent on another tenant's client site and
 * caused their commercial data to leave the platform.
 */
export async function GET(request: Request) {
  const user = await requireApiUser();
  if (user instanceof NextResponse) return user;

  const url = new URL(request.url);
  const siteId = url.searchParams.get("siteId");

  if (!siteId) {
    return NextResponse.json({ error: "siteId is required" }, { status: 400 });
  }

  if (!(await loadOwnedSite<{ id: string }>(siteId, { id: true }))) {
    return NextResponse.json({ error: "Unknown site" }, { status: 404 });
  }

  const state = await loadConsentState(siteId);

  return NextResponse.json({
    connected: state !== null,
    consent: state,
    disclosure: AI_CONSENT_DISCLOSURE,
  });
}

/** Grant or revoke consent. */
export async function POST(request: Request) {
  const user = await requireApiUser();
  if (user instanceof NextResponse) return user;

  const body: unknown = await request.json().catch(() => null);
  const parsed = BodySchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "siteId, granted (boolean) and a valid email are required.",
        details: parsed.error.flatten().fieldErrors,
      },
      { status: 400 },
    );
  }

  // Owner-scoped before writing. `setConsent` takes a siteId straight from the
  // body, so without this check any caller could rewrite any site's consent.
  if (
    !(await loadOwnedSite<{ id: string }>(parsed.data.siteId, { id: true }))
  ) {
    return NextResponse.json({ error: "Unknown site" }, { status: 404 });
  }

  try {
    const state = await setConsent(parsed.data);
    return NextResponse.json({ consent: state });
  } catch (error) {
    if (error instanceof StrategyError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    console.error("Consent update failed:", error instanceof Error ? error.message : error);
    return NextResponse.json(
      { error: toSafeErrorMessage(error, "Could not update consent") },
      { status: 500 },
    );
  }
}