import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { completeConnection, syncSite } from "@/lib/gsc/service";
import { consumeOAuthState } from "@/lib/gsc/oauth-state";
import { OAuthError } from "@/lib/gsc/oauth";
import { safeEqual } from "@/lib/gsc/crypto";
import { normalizeSiteUrl } from "@/lib/gsc/property-url";

export const dynamic = "force-dynamic";

const PropertySchema = z.string().min(1).max(2048);

/**
 * OAuth callback.
 *
 * Verifies `state` against the httpOnly cookie before exchanging anything. If
 * the state does not match, the request did not originate from our own connect
 * flow and must be rejected outright.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const store = await cookies();
  const returnTo = store.get("gsc_return_to")?.value ?? "/";
  store.delete("gsc_return_to");

  function fail(message: string, status = 400): NextResponse {
    return NextResponse.redirect(new URL(`/gsc/connected?error=${encodeURIComponent(message)}`, url.origin), {
      status,
    });
  }

  const error = url.searchParams.get("error");
  if (error) {
    return fail(
      url.searchParams.get("error_description") ?? `Google returned: ${error}`,
    );
  }

  const code = url.searchParams.get("code");
  const returnedState = url.searchParams.get("state");
  const property = url.searchParams.get("property");

  if (!code || !returnedState) return fail("Google did not return an authorization code.");

  const stored = await consumeOAuthState();
  if (!stored) {
    return fail("The connection expired or was already used. Start again from the site page.", 400);
  }

  // Constant-time compare so the state cannot be recovered by timing.
  if (!safeEqual(returnedState, stored.state)) {
    return fail("Security check failed: the request did not come from this app.", 403);
  }

  const parsedProperty = PropertySchema.safeParse(property);
  if (!parsedProperty.success) {
    return fail("No Search Console property was selected.");
  }

  try {
    const normalised = normalizeSiteUrl(parsedProperty.data);
    const { siteId } = await completeConnection({
      code,
      propertyUrl: normalised,
    });

    // Sync immediately so the user lands on real data rather than an empty
    // screen. A failure here is non-fatal: the connection is valid, and the
    // user can trigger another sync.
    try {
      await syncSite(siteId);
    } catch (syncError) {
      console.error("Initial Search Console sync failed:", syncError);
      return NextResponse.redirect(
        new URL(
          `/gsc/connected?siteId=${siteId}&sync=failed`,
          url.origin,
        ),
      );
    }

    return NextResponse.redirect(
      new URL(`/gsc/connected?siteId=${siteId}&sync=ok`, url.origin),
    );
  } catch (caught) {
    const message =
      caught instanceof OAuthError ? caught.message : "Could not complete the Search Console connection.";
    console.error("OAuth callback failed:", caught);
    return fail(message, caught instanceof OAuthError ? 400 : 500);
  }
}

/** Connection status, so the client can refresh after the OAuth redirect. */
export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null);
  const parsed = z.object({ siteId: z.string().min(1) }).safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "siteId is required" }, { status: 400 });
  }

  const connection = await prisma.gscConnection.findUnique({
    where: { siteId: parsed.data.siteId },
    select: { propertyUrl: true, accountEmail: true, lastSyncAt: true },
  });

  const rows = await prisma.queryPerformance.count({
    where: { siteId: parsed.data.siteId },
  });

  return NextResponse.json({
    connected: Boolean(connection),
    propertyUrl: connection?.propertyUrl ?? null,
    accountEmail: connection?.accountEmail ?? null,
    lastSyncAt: connection?.lastSyncAt ?? null,
    rows,
  });
}