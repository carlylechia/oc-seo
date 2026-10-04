import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import {
  listAccountsForOwner,
  listUnlinkedProperties,
  linkProperty,
  getAccountAccessToken,
  accountVisibleToUser,
} from "@/lib/gsc/service";
import { buildAuthUrl, readConfig } from "@/lib/gsc/oauth";
import { apiUserId, requireApiUser } from "@/lib/auth/api-guard";
import { loadOwnedSite, isOperator } from "@/lib/auth/session";
import { createOAuthState } from "@/lib/gsc/oauth-state";
import { normalizeSiteUrl } from "@/lib/gsc/property-url";
import { toSafeErrorMessage } from "@/lib/security/errors";

export const dynamic = "force-dynamic";

const LinkSchema = z.object({
  accountId: z.string().min(1),
  propertyUrl: z.string().min(1).max(2048),
});

/**
 * Connection state for a site.
 *
 * `mode=accounts` returns the connected Google accounts with every property
 * they reach. That is the agency workflow: connect once, then attach a client's
 * property to that account rather than re-authorising per client.
 */
export async function GET(request: Request) {
  // Authentication first, before anything else is read.
  //
  // This handler used to require no session at all, and `mode=accounts` needed
  // no parameters — so it returned every connected Google account's id, email
  // and last error to anyone who asked. That id is precisely what `PUT` below
  // consumes to dump the account's full client property list, so the two
  // endpoints chained into a full client-portfolio disclosure in two requests.
  const userId = await apiUserId();
  if (!userId) {
    return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  }

  const url = new URL(request.url);
  const siteId = url.searchParams.get("siteId");
  const mode = url.searchParams.get("mode");

  // The account listing is site-independent: an agency may want to attach a
  // property to a site before any site exists, so it must not require a siteId.
  // It is NOT tenant-independent: each caller sees only the accounts reaching
  // their own sites (operators see all, matching the dashboard). Serving the
  // unscoped list here was a full client-portfolio disclosure in one request.
  if (mode === "accounts") {
    const accounts = await listAccountsForOwner(userId, {
      operator: await isOperator(),
    });
    return NextResponse.json({ accounts });
  }

  if (!siteId) {
    return NextResponse.json({ error: "siteId is required" }, { status: 400 });
  }

  // Owner-scoped. This was `prisma.site.findUnique({ where: { id: siteId } })`,
  // which happily returned any site on the platform along with the Google
  // account email attached to it.
  const site = await loadOwnedSite<{ id: string; origin: string }>(siteId, {
    id: true,
    origin: true,
  });
  if (!site) {
    return NextResponse.json({ error: "Unknown site" }, { status: 404 });
  }

  const connection = await prisma.propertyAccess.findUnique({
    where: { siteId },
    include: {
      account: { select: { id: true, email: true, lastUsedAt: true, lastError: true } },
    },
  });

  if (connection) {
    const lastRun = await prisma.syncRun.findFirst({
      where: { siteId, status: "COMPLETE" },
      orderBy: { startedAt: "desc" },
      select: { startedAt: true, rowsFetched: true },
    });

    return NextResponse.json({
      connected: true,
      accountId: connection.account.id,
      accountEmail: connection.account.email,
      propertyUrl: connection.propertyUrl,
      lastSyncAt: lastRun?.startedAt ?? null,
      lastError: connection.account.lastError,
    });
  }

  // Not connected: hand back a URL that starts the consent flow. Google shows
  // its own property picker, so this stays reliable rather than depending on a
  // local property list.
  let authUrl: string;
  try {
    const config = readConfig();
    const state = await createOAuthState(site.id);
    authUrl = buildAuthUrl(config, state);
  } catch (error) {
    console.error("Properties OAuth config failed:", error instanceof Error ? error.message : error);
    return NextResponse.json(
      {
        connected: false,
        origin: site.origin,
        error: toSafeErrorMessage(error, "Google OAuth is not configured."),
      },
      { status: 500 },
    );
  }

  return NextResponse.json({ connected: false, origin: site.origin, authUrl });
}

/**
 * Link an already-authorised property to a site.
 *
 * The agency path: consent happens once per Google account, and each client's
 * property is attached afterwards without another round trip to Google.
 */
export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null);
  const parsed = LinkSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      { error: "accountId and propertyUrl are required" },
      { status: 400 },
    );
  }

  const { accountId, propertyUrl } = parsed.data;

  const user = await requireApiUser();
  if (user instanceof NextResponse) return user;

  // The account id is caller-supplied, so it proves nothing on its own. Only
  // an account reaching this caller's own sites may be spent or enumerated —
  // otherwise any signed-in user could dump any agency's client portfolio.
  // Unknown and not-yours share one 404, so neither answer is an oracle.
  const operator = await isOperator();
  if (
    !(await accountVisibleToUser(parsed.data.accountId, user.userId, {
      operator,
    }))
  ) {
    return NextResponse.json({ error: "Unknown account" }, { status: 404 });
  }

  try {
    const normalised = normalizeSiteUrl(propertyUrl);
    const accessToken = await getAccountAccessToken(accountId);

    // `ownerId` is required now that many accounts may hold the same domain.
    // Without it the link would land on whichever row happened to match the
    // origin, which is how one agency could end up reading another's client data.
    const result = await linkProperty({
      accountId,
      accessToken,
      propertyUrl: normalised,
      ownerId: user.userId,
    });

    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    console.error("Property link failed:", error instanceof Error ? error.message : error);
    return NextResponse.json(
      { error: toSafeErrorMessage(error, "Could not link property") },
      { status: 502 },
    );
  }
}

/** Properties this account can read that are not yet attached to a site. */
export async function PUT(request: Request) {
  const body: unknown = await request.json().catch(() => null);
  const parsed = z.object({ accountId: z.string().min(1) }).safeParse(body);

  if (!parsed.success) {
    return NextResponse.json({ error: "accountId is required" }, { status: 400 });
  }

  // Returns every Search Console property this Google account can read — for an
  // agency that is the client portfolio. It was reachable with any accountId and
  // no session.
  const user = await requireApiUser();
  if (user instanceof NextResponse) return user;

  // Same ownership rule as POST above: the account must reach one of the
  // caller's own sites, or the response is another tenant's portfolio.
  if (
    !(await accountVisibleToUser(parsed.data.accountId, user.userId, {
      operator: await isOperator(),
    }))
  ) {
    return NextResponse.json({ error: "Unknown account" }, { status: 404 });
  }

  try {
    const available = await listUnlinkedProperties(parsed.data.accountId);
    return NextResponse.json({
      available: available.map((entry) => entry.siteUrl),
    });
  } catch (error) {
    console.error("Property list failed:", error instanceof Error ? error.message : error);
    return NextResponse.json(
      {
        error: toSafeErrorMessage(error, "Could not list properties"),
      },
      { status: 502 },
    );
  }
}