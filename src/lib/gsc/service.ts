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
 */
export async function syncSite(siteId: string, input?: {
  days?: number;
  fetchImpl?: typeof fetch;
}): Promise<{ rows: number; opportunities: QueryPerformance[] }> {
  const connection = await prisma.gscConnection.findUnique({ where: { siteId } });
  if (!connection) throw new OAuthError("No Search Console connection for this site.");

  const fetchImpl = input?.fetchImpl ?? fetch;
  const accessToken = await getAccessToken(siteId, fetchImpl);

  const end = new Date();
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - (input?.days ?? 90));

  const toApi = (date: Date) => date.toISOString().slice(0, 10);

  const rows = await fetchPerformance(
    accessToken,
    connection.propertyUrl,
    { startDate: toApi(start), endDate: toApi(end) },
    { fetchImpl },
  );

  const startDate = new Date(`${toApi(start)}T00:00:00Z`);
  const endDate = new Date(`${toApi(end)}T00:00:00Z`);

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

  await prisma.gscConnection.update({
    where: { siteId },
    data: { lastSyncAt: new Date(), lastError: null },
  });

  return { rows: rows.length, opportunities: rows };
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