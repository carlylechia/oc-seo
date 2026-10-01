import { NextResponse } from "next/server";
import { z } from "zod";
import { loadConsentState, setConsent, StrategyError } from "@/lib/intel/strategy-service";
import { AI_CONSENT_DISCLOSURE } from "@/lib/intel/consent";

export const dynamic = "force-dynamic";

const BodySchema = z.object({
  siteId: z.string().min(1),
  granted: z.boolean(),
  email: z.string().email().max(320),
});

/** Read the current consent state plus the wording needed to grant it. */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const siteId = url.searchParams.get("siteId");

  if (!siteId) {
    return NextResponse.json({ error: "siteId is required" }, { status: 400 });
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

  try {
    const state = await setConsent(parsed.data);
    return NextResponse.json({ consent: state });
  } catch (error) {
    if (error instanceof StrategyError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not update consent" },
      { status: 500 },
    );
  }
}