import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { prisma } from "@/lib/db";
import {
  upsertAccount,
  linkProperty,
  syncSite,
  exchangeCode,
  readConfig,
} from "@/lib/gsc/service";
import { consumeOAuthState } from "@/lib/gsc/oauth-state";
import { OAuthError, fetchUserEmail } from "@/lib/gsc/oauth";
import { safeEqual } from "@/lib/gsc/crypto";
import { normalizeSiteUrl } from "@/lib/gsc/property-url";
import { listSites, matchPropertyForOrigin } from "@/lib/gsc/search-console";
import { loadOwnedSite } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

import { requireApiUser } from "@/lib/auth/api-guard";

const PropertySchema = z.string().min(1).max(2048);

/**
 * Redirect the user back to the app, carrying any failure in the query string.
 *
 * `NextResponse.redirect` only accepts real redirect statuses (301/302/303/
 * 307/308). Passing an error status such as 400 or 403 throws a RangeError
 * before the response is built — which is what turned every failure in this
 * handler into an opaque 500. So we always redirect with 303 and carry the
 * original status as a parameter the result page can read.
 */
function redirectTo(
  origin: string,
  params: Record<string, string | number | undefined>,
  status: 303 = 303,
): NextResponse {
  const target = new URL("/gsc/connected", origin);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) target.searchParams.set(key, String(value));
  }
  return NextResponse.redirect(target, { status });
}

/**
 * OAuth callback.
 *
 * Verifies `state` against the httpOnly cookie before exchanging anything. If
 * it does not match, the request did not originate from our own connect flow and
 * must be rejected outright.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const store = await cookies();
  const returnTo = store.get("gsc_return_to")?.value ?? "/";
  store.delete("gsc_return_to");
  void returnTo;

  const fail = (message: string, status = 400) =>
    redirectTo(url.origin, { error: message, status });

  const denied = url.searchParams.get("error");
  if (denied) {
    return fail(
      url.searchParams.get("error_description") ?? `Google returned: ${denied}`,
    );
  }

  const code = url.searchParams.get("code");
  const returnedState = url.searchParams.get("state");

  if (!code || !returnedState) {
    return fail("Google did not return an authorization code.");
  }

  // Defence in depth. The `state` cookie already proves this callback came from
  // our own connect flow, and that flow now requires a session — but the
  // callback exchanged an authorization code and wrote a Search Console link, so
  // it should not depend on a single upstream check being correct.
  //
  // Safe to require here: the session cookie is SameSite=Lax, and Google returns
  // the user via a top-level GET navigation, which does carry Lax cookies.
  const user = await requireApiUser();
  if (user instanceof NextResponse) {
    return fail("Your session ended before the connection finished. Sign in and try again.");
  }

  const stored = await consumeOAuthState();
  if (!stored) {
    return fail("The connection expired or was already used. Start again from the site page.");
  }

  // Constant-time compare so the state cannot be recovered by timing.
  if (!safeEqual(returnedState, stored.state)) {
    return fail("Security check failed: the request did not come from this app.", 403);
  }

  const site = await loadOwnedSite<{ id: string; origin: string }>(
    stored.siteId,
    { id: true, origin: true },
  );
  if (!site) return fail("This site no longer exists.");

  try {
    // The property is NOT taken from the callback URL. Google redirects to the
    // exact redirect URI registered in the console, with only the standard
    // OAuth parameters — it will never echo a custom `property` param back.
    // So we exchange the code first, record the account, then resolve the
    // property from what that account can read.
    const config = readConfig();
    const tokens = await exchangeCode(config, code);

    const email = await fetchUserEmail(tokens.access_token);
    if (!email) {
      return fail("Google did not tell us which account authorised this. Try again.", 403);
    }

    // Recorded regardless of which property gets linked, so one consent covers
    // every property this login can read.
    const accountId = await upsertAccount({ email, tokens });

    const explicit = url.searchParams.get("property");
    let propertyUrl: string | null = null;

    if (explicit) {
      const parsed = PropertySchema.safeParse(explicit);
      if (!parsed.success) return fail("No Search Console property was selected.");
      propertyUrl = normalizeSiteUrl(parsed.data);
    } else {
      const properties = await listSites(tokens.access_token);
      const match = matchPropertyForOrigin(properties, site.origin);

      if (!match) {
        // The single most common cause is connecting the wrong Google account:
        // people have several, and the consent screen defaults to whichever is
        // signed in. So report *which* account connected and *what* it can
        // actually see — that turns "it failed" into an actionable fix.
        const available = properties.map((entry) => entry.siteUrl);

        console.warn("No Search Console property matched", {
          site: site.origin,
          connectedEmail: email,
          availableProperties: available,
        });

        const detail =
          available.length === 0
            ? "That account has no Search Console properties at all."
            : `That account can only see: ${available.join(", ")}.`;

        return fail(
          `You connected as ${email}, which has no ` +
            `Search Console property for ${new URL(site.origin).hostname}. ${detail} ` +
            `Check that the domain is added in Search Console under that same ` +
            `account, or connect the account that owns it.`,
          409,
        );
      }

      propertyUrl = normalizeSiteUrl(match.siteUrl);
    }

    const { siteId } = await linkProperty({
      accountId,
      accessToken: tokens.access_token,
      propertyUrl,
      ownerId: user.userId,
    });

    // Sync immediately so the user lands on real data rather than an empty
    // screen. A failure here is non-fatal: the link is valid, and the user can
    // trigger another sync.
    try {
      await syncSite(siteId);
    } catch (syncError) {
      console.error("Initial Search Console sync failed:", syncError);
      return redirectTo(url.origin, { siteId, sync: "failed" });
    }

    return redirectTo(url.origin, { siteId, sync: "ok" });

  } catch (caught) {
    const message =
      caught instanceof OAuthError
        ? caught.message
        : caught instanceof Error
          ? caught.message
          : "Could not complete the Search Console connection.";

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

  // Authenticated and owner-scoped. This used to answer anyone who asked,
  // leaking the connected account's email, the property URL and the row
  // count for any site id on the platform.
  const user = await requireApiUser();
  if (user instanceof NextResponse) return user;
  if (!(await loadOwnedSite<{ id: string }>(parsed.data.siteId, { id: true }))) {
    return NextResponse.json({ error: "Unknown site" }, { status: 404 });
  }

  const connection = await prisma.propertyAccess.findUnique({
    where: { siteId: parsed.data.siteId },
    include: { account: { select: { email: true, lastUsedAt: true } } },
  });

  const rows = await prisma.queryPerformance.count({
    where: { siteId: parsed.data.siteId },
  });

  return NextResponse.json({
    connected: Boolean(connection),
    propertyUrl: connection?.propertyUrl ?? null,
    accountEmail: connection?.account.email ?? null,
    lastSyncAt: connection?.account.lastUsedAt ?? null,
    rows,
  });
}