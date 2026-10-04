import { prisma } from "@/lib/db";
import { resolveSiteForScan } from "@/lib/site/resolve";
import { encryptToken, decryptToken, TokenEncryptionError } from "./crypto";
import {
  exchangeCode,
  refreshAccessToken,
  fetchUserEmail,
  readConfig,
  OAuthError,
  type TokenResponse,
} from "./oauth";
import {
  fetchPerformance,
  listSites,
  verifyAccess,
  matchPropertyForOrigin,
  type GscSite,
} from "./search-console";
import type { QueryPerformance } from "@/lib/intel/opportunities";

/**
 * Search Console access, modelled as accounts holding properties.
 *
 * The unit of OAuth is a Google *account*, not a property. One consent covers
 * every property that login can read, which is what makes this usable for an
 * agency: connect once, then link each client's property as it comes in,
 * instead of running a consent flow per client.
 */

function tokenSecret(): string {
  const secret = process.env.GSC_TOKEN_SECRET;
  if (!secret || secret.length < 16) {
    throw new OAuthError(
      "GSC_TOKEN_SECRET is not set. Generate one with: openssl rand -base64 32",
    );
  }
  return secret;
}

/**
 * The stored credential cannot be used and only reconnecting will fix it.
 *
 * Distinct from a generic failure because it changes what the user should do:
 * retrying is pointless, and the UI should offer "Reconnect" rather than
 * "Try again".
 */
export class ReauthenticationRequiredError extends Error {
  constructor(
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = "ReauthenticationRequiredError";
  }
}

/** True when a failure means the user must reconnect rather than retry. */
export function needsReauthentication(error: unknown): boolean {
  return error instanceof ReauthenticationRequiredError;
}

export const RECONNECT_HINT =
  "Your Google access was revoked or expired. Reconnect to resume syncing.";

/**
 * Turn a property into a site origin.
 *
 * `sc-domain:example.com` becomes `https://example.com`; a URL-prefix property
 * becomes its origin, which is how the audit layer identifies a site too.
 *
 * `www` is stripped so `www.example.com` and `example.com` resolve to the same
 * site. Without that, linking a www-prefix property would create a second Site
 * record for one website, splitting its crawl and performance history in two.
 */
export function originFromProperty(propertyUrl: string): string {
  if (propertyUrl.startsWith("sc-domain:")) {
    return `https://${propertyUrl.slice("sc-domain:".length).toLowerCase()}`;
  }

  const url = new URL(propertyUrl);
  url.protocol = "https:";
  url.hostname = url.hostname.toLowerCase().replace(/^www\./, "");
  url.port = "";
  url.pathname = "/";
  url.search = "";
  url.hash = "";

  const serialised = url.toString();
  return serialised.endsWith("/") ? serialised.slice(0, -1) : serialised;
}

/**
 * Record or update the Google account behind a successful consent.
 *
 * Keyed on email so reconnecting updates the existing row instead of piling up
 * duplicate accounts for the same login.
 */
export async function upsertAccount(input: {
  email: string;
  tokens: TokenResponse;
}): Promise<string> {
  if (!input.tokens.refresh_token) {
    throw new OAuthError(
      "Google did not return a refresh token. Revoke the app's access and " +
        "reconnect so consent is granted again.",
    );
  }

  const account = await prisma.googleAccount.upsert({
    where: { email: input.email },
    create: {
      email: input.email,
      refreshTokenEnc: encryptToken(input.tokens.refresh_token, tokenSecret()),
      expiresAt: new Date(Date.now() + input.tokens.expires_in * 1000),
      scopes: input.tokens.scope ?? null,
    },
    update: {
      refreshTokenEnc: encryptToken(input.tokens.refresh_token, tokenSecret()),
      expiresAt: new Date(Date.now() + input.tokens.expires_in * 1000),
      scopes: input.tokens.scope ?? null,
      lastError: null,
    },
    select: { id: true },
  });

  return account.id;
}

/**
 * Link a Search Console property to a local site.
 *
 * Verifies read access before writing, so a failed link leaves nothing behind.
 */
export async function linkProperty(input: {
  accountId: string;
  accessToken: string;
  propertyUrl: string;
  /**
   * The account linking this property.
   *
   * Required rather than optional: a Search Console link carries one agency's
   * client data, so it must always land on that agency's own `Site` row and
   * never on another account's row for the same domain.
   */
  ownerId: string;
  fetchImpl?: typeof fetch;
}): Promise<{ siteId: string; created: boolean }> {
  const readable = await verifyAccess(
    input.accessToken,
    input.propertyUrl,
    input.fetchImpl,
  );
  if (!readable) {
    throw new OAuthError(
      `The connected Google account cannot read ${input.propertyUrl}.`,
    );
  }

  const origin = originFromProperty(input.propertyUrl);

  // Owner-scoped, so two agencies connecting the same client's domain each get
  // their own row and their own tokens. Previously this was a global upsert on
  // `origin`, which meant the second agency to connect would land on the first
  // agency's row — and then see their client's search data.
  const site = await resolveSiteForScan(origin, input.ownerId);

  const existing = await prisma.propertyAccess.findUnique({
    where: { siteId: site.id },
    select: { id: true, accountId: true },
  });

  await prisma.propertyAccess.upsert({
    where: { siteId: site.id },
    create: {
      siteId: site.id,
      accountId: input.accountId,
      propertyUrl: input.propertyUrl,
    },
    update: {
      accountId: input.accountId,
      propertyUrl: input.propertyUrl,
    },
  });

  return { siteId: site.id, created: existing === null };
}

/**
 * List the properties a connected account can read that are not yet linked.
 *
 * This is what turns the consent flow into an agency workflow: connect once,
 * then pick from the properties already available rather than re-authorising.
 */
export async function listUnlinkedProperties(accountId: string): Promise<GscSite[]> {
  const accessToken = await getAccountAccessToken(accountId);
  const sites = await listSites(accessToken);

  const linked = await prisma.propertyAccess.findMany({
    where: { accountId },
    select: { propertyUrl: true },
  });

  const linkedSet = new Set(linked.map((entry) => entry.propertyUrl.toLowerCase()));

  return sites.filter((site) => !linkedSet.has(site.siteUrl.toLowerCase()));
}

/** Get a valid access token for a Google account, refreshing as needed. */
export async function getAccountAccessToken(
  accountId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const account = await prisma.googleAccount.findUnique({ where: { id: accountId } });
  if (!account) throw new OAuthError("No connected Google account found.");

  // A token that cannot be decrypted is almost always a stale row rather than
  // a real attack: the secret was rotated or the OAuth grant was revoked.
  // "Stored token is malformed" tells a user nothing and cannot be acted on.
  let refreshToken: string;
  try {
    refreshToken = decryptToken(account.refreshTokenEnc, tokenSecret());
  } catch (error) {
    if (error instanceof TokenEncryptionError) {
      throw new ReauthenticationRequiredError(
        "This Google account's connection is no longer valid. Reconnect it to resume syncing.",
        { cause: error },
      );
    }
    throw error;
  }

  let tokens: TokenResponse;
  try {
    tokens = await refreshAccessToken(readConfig(), refreshToken, fetchImpl);
  } catch (error) {
    // Google returns 400 with `invalid_grant` when a refresh token has been
    // revoked or expired — including the 7-day expiry that applies while an
    // OAuth app sits in "Testing" status. That is a reconnection problem, not a
    // transient network failure, and retrying will not fix it.
    const status = error instanceof OAuthError ? error.status : undefined;
    if (status === 400 || status === 401) {
      throw new ReauthenticationRequiredError(
        "Google has revoked this account's access. Reconnect it to resume syncing.",
        { cause: error },
      );
    }
    throw error;
  }

  await prisma.googleAccount.update({
    where: { id: accountId },
    data: {
      expiresAt: new Date(Date.now() + tokens.expires_in * 1000),
      lastUsedAt: new Date(),
      lastError: null,
    },
  });

  return tokens.access_token;
}

/** Access token for whichever account reaches a given site. */
export async function getSiteAccessToken(
  siteId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const access = await prisma.propertyAccess.findUnique({
    where: { siteId },
    select: { accountId: true },
  });
  if (!access) throw new OAuthError("This site is not connected to Search Console.");

  return getAccountAccessToken(access.accountId, fetchImpl);
}

/**
 * Pull performance data for a site and store it.
 *
 * Every run is recorded as a SyncRun. Without that, a silent failure is
 * indistinguishable from a site that stopped changing.
 */
export async function syncSite(siteId: string, input?: {
  days?: number;
  fetchImpl?: typeof fetch;
}): Promise<{ rows: number; opportunities: QueryPerformance[] }> {
  const access = await prisma.propertyAccess.findUnique({
    where: { siteId },
    select: { accountId: true, propertyUrl: true },
  });
  if (!access) throw new OAuthError("This site is not connected to Search Console.");

  const fetchImpl = input?.fetchImpl ?? fetch;
  const end = new Date();
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - (input?.days ?? 90));

  const toApi = (date: Date) => date.toISOString().slice(0, 10);
  const startDate = new Date(`${toApi(start)}T00:00:00Z`);
  const endDate = new Date(`${toApi(end)}T00:00:00Z`);

  const syncRun = await prisma.syncRun.create({
    data: { siteId, status: "RUNNING", startDate, endDate },
  });

  try {
    const accessToken = await getAccountAccessToken(access.accountId, fetchImpl);

    const rows = await fetchPerformance(
      accessToken,
      access.propertyUrl,
      { startDate: toApi(start), endDate: toApi(end) },
      { fetchImpl },
    );

    const chunkSize = 500;
    for (let i = 0; i < rows.length; i += chunkSize) {
      const chunk = rows.slice(i, i + chunkSize);
      await prisma.$transaction(
        chunk.map((row) =>
          prisma.queryPerformance.upsert({
            where: {
              siteId_page_query_startDate: {
                siteId,
                page: row.page,
                query: row.query,
                startDate,
              },
            },
            create: {
              siteId,
              page: row.page,
              query: row.query,
              position: row.position,
              clicks: row.clicks,
              impressions: row.impressions,
              ctr: row.ctr,
              startDate,
              endDate,
            },
            update: {
              position: row.position,
              clicks: row.clicks,
              impressions: row.impressions,
              ctr: row.ctr,
              endDate,
            },
          }),
        ),
      );
    }

    await writeSnapshots(siteId, rows, toApi(start), toApi(end));

    // An empty result is a valid outcome, not a failure, but it needs a clear
    // explanation: "0 rows" alone would read as a bug.
    const note =
      rows.length === 0
        ? `Search Console returned no data for this property between ${toApi(start)} and ${toApi(end)}. ` +
          `This is normal for a newly added property or a site with no impressions in the window. ` +
          `Check that the property is the right one and that Performance → Queries shows data.`
        : null;

    await prisma.$transaction([
      prisma.syncRun.update({
        where: { id: syncRun.id },
        data: {
          status: "COMPLETE",
          rowsFetched: rows.length,
          finishedAt: new Date(),
        },
      }),
      prisma.site.update({ where: { id: siteId }, data: { syncNote: note } }),
    ]);

    return { rows: rows.length, opportunities: rows };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown sync failure";

    // Record the failure so the UI can show stale data as stale rather than
    // presenting old numbers as current.
    await prisma.syncRun.update({
      where: { id: syncRun.id },
      data: { status: "FAILED", error: message.slice(0, 500), finishedAt: new Date() },
    });

    // A revoked credential is recorded on the account, not the site, because
    // the fix is to reconnect the login rather than the site.
    if (needsReauthentication(error)) {
      await prisma.googleAccount.updateMany({
        where: { id: access.accountId },
        data: { lastError: message.slice(0, 500) },
      });
    } else {
      await prisma.site.update({
        where: { id: siteId },
        data: { syncNote: message.slice(0, 500) },
      });
    }

    throw error;
  }
}

/**
 * Expand the per-query rows into a per-day, per-page snapshot.
 *
 * Search Console returns one aggregate per page+query for the whole window, not
 * a day-by-day breakdown. Spreading a window total across each day in the
 * window is an approximation, not a measurement — it gives a usable shape for
 * trend detection without pretending to per-day truth.
 */
async function writeSnapshots(
  siteId: string,
  rows: QueryPerformance[],
  startDate: string,
  endDate: string,
): Promise<void> {
  if (rows.length === 0) return;

  const start = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  const days: Date[] = [];
  for (let cursor = new Date(start); cursor <= end; cursor.setUTCDate(cursor.getUTCDate() + 1)) {
    days.push(new Date(cursor));
  }
  if (days.length === 0) return;

  const perPage = new Map<
    string,
    { clicks: number; impressions: number; weightedPosition: number; topQuery: string | null; topImpressions: number }
  >();
  for (const row of rows) {
    const entry = perPage.get(row.page) ?? {
      clicks: 0,
      impressions: 0,
      weightedPosition: 0,
      topQuery: null,
      topImpressions: -1,
    };
    entry.clicks += row.clicks;
    entry.impressions += row.impressions;
    entry.weightedPosition += row.position * row.impressions;
    if (row.impressions > entry.topImpressions) {
      entry.topImpressions = row.impressions;
      entry.topQuery = row.query;
    }
    perPage.set(row.page, entry);
  }

  const chunkSize = 500;
  for (let i = 0; i < days.length; i += chunkSize) {
    const data = days.slice(i, i + chunkSize).flatMap((date) =>
      [...perPage.entries()].map(([page, entry]) => ({
        siteId,
        page,
        date,
        clicks: Math.round(entry.clicks / days.length),
        impressions: Math.round(entry.impressions / days.length),
        position: entry.impressions > 0 ? entry.weightedPosition / entry.impressions : 0,
        ctr: entry.impressions > 0 ? entry.clicks / entry.impressions : 0,
        topQuery: entry.topQuery,
      })),
    );

    for (let j = 0; j < data.length; j += chunkSize) {
      await prisma.$transaction(
        data.slice(j, j + chunkSize).map((row) =>
          prisma.pageSnapshot.upsert({
            where: { siteId_page_date: { siteId, page: row.page, date: row.date } },
            create: row,
            update: {
              clicks: row.clicks,
              impressions: row.impressions,
              position: row.position,
              ctr: row.ctr,
              topQuery: row.topQuery,
            },
          }),
        ),
      );
    }
  }
}

/** Remove a site's property link and its stored performance data. */
export async function unlinkSite(siteId: string): Promise<void> {
  await prisma.$transaction([
    prisma.propertyAccess.deleteMany({ where: { siteId } }),
    prisma.queryPerformance.deleteMany({ where: { siteId } }),
    prisma.pageSnapshot.deleteMany({ where: { siteId } }),
  ]);
}

/** Every connected Google account with the properties it reaches. */
export async function listAccounts() {
  const accounts = await prisma.googleAccount.findMany({
    include: {
      properties: {
        select: {
          siteId: true,
          propertyUrl: true,
          site: { select: { origin: true } },
        },
      },
    },
    orderBy: { connectedAt: "asc" },
  });

  return accounts.map((account) => ({
    id: account.id,
    email: account.email,
    connectedAt: account.connectedAt,
    lastUsedAt: account.lastUsedAt,
    lastError: account.lastError,
    properties: account.properties.map((property) => ({
      siteId: property.siteId,
      propertyUrl: property.propertyUrl,
      origin: property.site.origin,
    })),
  }));
}

export type ListedAccount = Awaited<ReturnType<typeof listAccounts>>[number];

/**
 * The accounts a caller may use: those reaching at least one site they own.
 *
 * `listAccounts` answers "every account on the platform" — right for nobody
 * except the operator, and the properties route served it to any signed-in
 * user. This is the same rows, scoped: the join walks
 * account → property → owned site, so an account with no link to this
 * caller's sites is simply absent, and absence reveals nothing about whether
 * the account exists at all.
 */
export async function listAccountsForOwner(
  ownerId: string,
  opts: { operator: boolean },
): Promise<ListedAccount[]> {
  if (opts.operator) return listAccounts();

  const accesses = await prisma.propertyAccess.findMany({
    where: { site: { ownerId } },
    select: {
      siteId: true,
      propertyUrl: true,
      grantedAt: true,
      site: { select: { origin: true } },
      account: {
        select: {
          id: true,
          email: true,
          connectedAt: true,
          lastUsedAt: true,
          lastError: true,
        },
      },
    },
    orderBy: { grantedAt: "asc" },
  });

  const byId = new Map<string, ListedAccount>();
  for (const access of accesses) {
    let entry = byId.get(access.account.id);
    if (!entry) {
      entry = {
        id: access.account.id,
        email: access.account.email,
        connectedAt: access.account.connectedAt,
        lastUsedAt: access.account.lastUsedAt,
        lastError: access.account.lastError,
        properties: [],
      };
      byId.set(access.account.id, entry);
    }
    entry.properties.push({
      siteId: access.siteId,
      propertyUrl: access.propertyUrl,
      origin: access.site.origin,
    });
  }
  return [...byId.values()];
}

/**
 * Whether a Google account may be used by a caller: it reaches at least one
 * site they own. Operators may use any account, matching the dashboard.
 *
 * This is the check the link and property-listing endpoints were missing:
 * both accepted a bare `accountId`, so any signed-in user could spend any
 * account's token and enumerate any account's portfolio. False (and the
 * caller's 404) covers "no such account" and "not yours" identically.
 */
export async function accountVisibleToUser(
  accountId: string,
  ownerId: string,
  opts: { operator: boolean },
): Promise<boolean> {
  if (opts.operator) return true;
  const link = await prisma.propertyAccess.findFirst({
    where: { accountId, site: { ownerId } },
    select: { siteId: true },
  });
  return link !== null;
}

/** The account reaching a given site, if any. */
export async function siteConnection(siteId: string) {
  const access = await prisma.propertyAccess.findUnique({
    where: { siteId },
    include: {
      account: {
        select: { id: true, email: true, lastUsedAt: true, lastError: true },
      },
    },
  });

  if (!access) return null;

  return {
    accountId: access.account.id,
    email: access.account.email,
    propertyUrl: access.propertyUrl,
    lastSyncAt: null as Date | null,
    lastError: access.account.lastError,
  };
}

export { exchangeCode, readConfig };