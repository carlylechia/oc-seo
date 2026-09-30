import { prisma } from "@/lib/db";
import { encryptToken, decryptToken } from "./crypto";
import {
  exchangeCode,
  refreshAccessToken,
  fetchUserEmail,
  readConfig,
  OAuthError,
} from "./oauth";
import { fetchPerformance, listSites, verifyAccess, matchPropertyForOrigin } from "./search-console";
import type { QueryPerformance } from "@/lib/intel/opportunities";

/**
 * Search Console connection lifecycle.
 *
 * Responsibilities kept here rather than in the API routes so the same logic
 * serves both an interactive connect and a scheduled re-sync.
 */

/** Throw a clear configuration error rather than a confusing crypto failure. */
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
 * Complete an OAuth callback: exchange the code, verify the property, store.
 *
 * The property is verified *before* anything is written, so a failed connect
 * leaves no half-initialised row behind.
 */
export async function completeConnection(input: {
  code: string;
  propertyUrl: string;
  accountEmail?: string;
  fetchImpl?: typeof fetch;
}): Promise<{ siteId: string; origin: string }> {
  const config = readConfig();
  const fetchImpl = input.fetchImpl ?? fetch;

  const tokens = await exchangeCode(config, input.code, fetchImpl);

  // Google only returns a refresh token on first consent. Without it the
  // connection would work for an hour and then break with no way to recover.
  if (!tokens.refresh_token) {
    throw new OAuthError(
      "Google did not return a refresh token. Revoke the app's access and " +
        "reconnect so consent is granted again.",
    );
  }

  const readable = await verifyAccess(tokens.access_token, input.propertyUrl, fetchImpl);
  if (!readable) {
    throw new OAuthError(
      `The connected Google account cannot read ${input.propertyUrl}. ` +
        "Check that the account is an owner or full user on that property.",
    );
  }

  const email = input.accountEmail ?? (await fetchUserEmail(tokens.access_token, fetchImpl));
  const origin = originFromProperty(input.propertyUrl);

  const site = await prisma.site.upsert({
    where: { origin },
    create: { origin, name: new URL(origin).hostname },
    update: {},
  });

  await prisma.gscConnection.upsert({
    where: { siteId: site.id },
    create: {
      siteId: site.id,
      propertyUrl: input.propertyUrl,
      accountEmail: email ?? null,
      refreshTokenEnc: encryptToken(tokens.refresh_token, tokenSecret()),
      expiresAt: new Date(Date.now() + tokens.expires_in * 1000),
      scopes: tokens.scope ?? null,
    },
    update: {
      propertyUrl: input.propertyUrl,
      accountEmail: email ?? null,
      refreshTokenEnc: encryptToken(tokens.refresh_token, tokenSecret()),
      expiresAt: new Date(Date.now() + tokens.expires_in * 1000),
      lastError: null,
    },
  });

  return { siteId: site.id, origin };
}

/**
 * Turn a property into a site origin.
 *
 * `sc-domain:example.com` becomes `https://example.com`; a URL-prefix property
 * becomes its origin, which is how the audit layer identifies a site too.
 */
export function originFromProperty(propertyUrl: string): string {
  if (propertyUrl.startsWith("sc-domain:")) {
    return `https://${propertyUrl.slice("sc-domain:".length).toLowerCase()}`;
  }
  return new URL(propertyUrl).origin.toLowerCase();
}

/** Get a valid access token, refreshing if the cached one has expired. */
export async function getAccessToken(
  siteId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const connection = await prisma.gscConnection.findUnique({ where: { siteId } });
  if (!connection) throw new OAuthError("No Search Console connection for this site.");

  const refreshToken = decryptToken(connection.refreshTokenEnc, tokenSecret());

  // Access tokens are short-lived and are not cached: the refresh exchange is
  // cheap, and the encrypted refresh token is the only credential persisted.
  // `expiresAt` is retained on the row for observability rather than to skip
  // the call, since a cached token would go stale silently if the clock drifted.
  void connection.expiresAt;

  const tokens = await refreshAccessToken(readConfig(), refreshToken, fetchImpl);

  await prisma.gscConnection.update({
    where: { siteId },
    data: { expiresAt: new Date(Date.now() + tokens.expires_in * 1000) },
  });

  return tokens.access_token;
}

/**
 * Pull performance data for a connected site and store it.
 *
 * Storing the rows rather than only computing a report is what makes
 * "is this page improving?" answerable later.
 *
 * Every run is recorded as a SyncRun. Without that, a silent failure is
 * indistinguishable from a site that stopped changing.
 */
export async function syncSite(siteId: string, input?: {
  days?: number;
  fetchImpl?: typeof fetch;
}): Promise<{ rows: number; opportunities: QueryPerformance[] }> {
  const connection = await prisma.gscConnection.findUnique({ where: { siteId } });
  if (!connection) throw new OAuthError("No Search Console connection for this site.");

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
    const accessToken = await getAccessToken(siteId, fetchImpl);

    const rows = await fetchPerformance(
      accessToken,
      connection.propertyUrl,
      { startDate: toApi(start), endDate: toApi(end) },
      { fetchImpl },
    );

    // Upsert so a re-sync updates rather than duplicating. Chunked because
    // Postgres caps the parameter count in a single statement.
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

    // The time series. Each day of the window becomes one snapshot per page, so
    // a later query can reconstruct history without hitting Google again.
    await writeSnapshots(siteId, rows, toApi(start), toApi(end));

    await prisma.$transaction([
      prisma.syncRun.update({
        where: { id: syncRun.id },
        data: {
          status: "COMPLETE",
          rowsFetched: rows.length,
          finishedAt: new Date(),
        },
      }),
      prisma.gscConnection.update({
        where: { siteId },
        data: { lastSyncAt: new Date(), lastError: null },
      }),
    ]);

    return { rows: rows.length, opportunities: rows };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown sync failure";

    // Record the failure so the UI can show stale data as stale rather than
    // presenting old numbers as current.
    await prisma.$transaction([
      prisma.syncRun.update({
        where: { id: syncRun.id },
        data: { status: "FAILED", error: message.slice(0, 500), finishedAt: new Date() },
      }),
      prisma.gscConnection.update({
        where: { siteId },
        data: { lastError: message.slice(0, 500) },
      }),
    ]);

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
 *
 * Replacing only the days this window covers means older history is preserved
 * when a shorter window is synced.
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

  // Aggregate the window's rows per page once, then stamp that value on each
  // day in the window.
  const perPage = new Map<string, { clicks: number; impressions: number; weightedPosition: number; topQuery: string | null; topImpressions: number }>();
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

/** Remove a connection and the stored performance rows for that site. */
export async function disconnectSite(siteId: string): Promise<void> {
  await prisma.$transaction([
    prisma.gscConnection.deleteMany({ where: { siteId } }),
    prisma.queryPerformance.deleteMany({ where: { siteId } }),
  ]);
}

/** Properties the given access token can read, with the best match flagged. */
export async function availableProperties(
  accessToken: string,
  origin: string,
  fetchImpl: typeof fetch = fetch,
) {
  const sites = await listSites(accessToken, fetchImpl);
  const best = matchPropertyForOrigin(sites, origin);

  return {
    sites,
    recommended: best?.siteUrl ?? null,
  };
}