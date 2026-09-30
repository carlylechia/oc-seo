import { z } from "zod";
import { ENDPOINTS } from "./oauth";
import { normaliseGscRows } from "@/lib/intel/gsc";
import type { QueryPerformance } from "@/lib/intel/opportunities";

/**
 * Search Analytics API client.
 *
 * Free, first-party, and authoritative — this is the substitute for a paid
 * third-party data provider, and the reason the strategy engine works without
 * a subscription.
 */

/** A property the connected account can read. */
export const GscSiteSchema = z.object({
  siteUrl: z.string(),
  permissionLevel: z.string().optional(),
});
export type GscSite = z.infer<typeof GscSiteSchema>;

const GscSitesResponseSchema = z.object({
  siteEntry: z.array(GscSiteSchema).default([]),
});

/** A property that covers the whole domain, e.g. "sc-domain:example.com". */
export function isDomainProperty(propertyUrl: string): boolean {
  return propertyUrl.startsWith("sc-domain:");
}

export function searchAnalyticsUrl(propertyUrl: string): string {
  return ENDPOINTS.SEARCH_ANALYTICS_QUERY.replace("{siteUrl}", encodeURIComponent(propertyUrl));
}

/** List every Search Console property this access token can read. */
export async function listSites(
  accessToken: string,
  fetchImpl: typeof fetch = fetch,
): Promise<GscSite[]> {
  const response = await fetchImpl(ENDPOINTS.SEARCH_ANALYTICS, {
    headers: {
      authorization: `Bearer ${accessToken}`,
      "content-type": "application/json",
    },
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`Could not list Search Console properties (${response.status}). ${detail.slice(0, 300)}`);
  }

  const payload: unknown = await response.json();
  return GscSitesResponseSchema.parse(payload).siteEntry;
}

/**
 * Verify the token can actually read this property.
 *
 * Called before storing a connection. Without it, a user could connect a
 * property they cannot read and every subsequent sync would fail with a
 * confusing 403 rather than an immediate, clear rejection at connect time.
 */
export async function verifyAccess(
  accessToken: string,
  propertyUrl: string,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  const response = await fetchImpl(searchAnalyticsUrl(propertyUrl), {
    method: "POST",
    headers: {
      authorization: `Bearer ${accessToken}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      startDate: "2024-01-01",
      endDate: "2024-01-07",
      dimensions: ["query"],
      rowLimit: 1,
    }),
  });

  // 400 is acceptable here: the request reached the property and was parsed,
  // it was just outside the available date range. Anything else is a real denial.
  return response.ok || response.status === 400;
}

export interface FetchWindow {
  startDate: string; // YYYY-MM-DD
  endDate: string;
}

/**
 * Pull performance rows for a property.
 *
 * Paginates because the API caps rows per request. `rowLimit` above 25,000 is
 * ignored by Google; we stay under it and follow `startRow`.
 *
 * Dates are clamped: Search Console only holds 16 months of data, and asking for
 * more returns an error rather than an empty result.
 */
export async function fetchPerformance(
  accessToken: string,
  propertyUrl: string,
  window: FetchWindow,
  options: { maxRows?: number; fetchImpl?: typeof fetch } = {},
): Promise<QueryPerformance[]> {
  const { maxRows = 50_000, fetchImpl = fetch } = options;

  const { startDate, endDate } = clampWindow(window);

  const collected: QueryPerformance[] = [];
  let startRow = 0;
  const pageSize = 25_000;

  while (collected.length < maxRows) {
    const response = await fetchImpl(searchAnalyticsUrl(propertyUrl), {
      method: "POST",
      headers: {
        authorization: `Bearer ${accessToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        startDate,
        endDate,
        // Order matters: our normaliser requires [query, page].
        dimensions: ["query", "page"],
        rowLimit: pageSize,
        startRow,
        dataState: "final",
      }),
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new Error(`Search Analytics request failed (${response.status}). ${detail.slice(0, 300)}`);
    }

    const payload: unknown = await response.json();

    // The API wraps rows in an envelope; normaliseGscRows wants the array.
    const envelope = payload as { rows?: unknown };
    if (typeof envelope !== "object" || envelope === null || !Array.isArray(envelope.rows)) {
      throw new Error("Unexpected Search Analytics response shape.");
    }

    // `sc-domain:` properties have no scheme; resolve relative page paths
    // against https so stored URLs are absolute and match the audit layer.
    const origin = propertyUrl.replace(/^sc-domain:/, "https://");
    const rows = normaliseGscRows(envelope.rows, origin);

    collected.push(...rows);

    // Fewer rows than requested means we have reached the end.
    if (rows.length < pageSize) break;
    startRow += pageSize;
  }

  return collected.slice(0, maxRows);
}

/** Format a Date as YYYY-MM-DD in UTC. */
export function toApiDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Search Console retains 16 months of data. */
export const RETENTION_MONTHS = 16;

/**
 * Clamp a requested window to what Search Console will actually answer.
 *
 * Requesting data older than the retention window returns a 400, which would
 * surface to the user as an opaque failure. Clamping turns it into a correct,
 * if slightly shorter, result.
 */
export function clampWindow(window: FetchWindow): FetchWindow {
  const end = new Date(`${window.endDate}T00:00:00Z`);
  const start = new Date(`${window.startDate}T00:00:00Z`);

  const earliest = new Date(end);
  earliest.setUTCMonth(earliest.getUTCMonth() - RETENTION_MONTHS);

  const clampedStart = start < earliest ? earliest : start;

  // A future end date would be rejected; cap it at today.
  const today = new Date();
  today.setUTCHours(23, 59, 59, 999);
  const clampedEnd = end > today ? today : end;

  return {
    startDate: toApiDate(clampedStart),
    endDate: toApiDate(clampedEnd),
  };
}

/**
 * Find the property that best matches an origin.
 *
 * Users more often have the domain property (`sc-domain:`) than a URL-prefix
 * one, and we prefer the broader property because it covers every subdomain.
 */
export function matchPropertyForOrigin(sites: GscSite[], origin: string): GscSite | null {
  const hostname = new URL(origin).hostname.toLowerCase().replace(/^www\./, "");

  const domainProperty = sites.find(
    (site) => site.siteUrl.toLowerCase() === `sc-domain:${hostname}`,
  );
  if (domainProperty) return domainProperty;

  const prefixProperty = sites.find((site) => {
    const url = site.siteUrl.toLowerCase();
    if (!url.startsWith("https://") && !url.startsWith("http://")) return false;
    try {
      const siteHost = new URL(site.siteUrl).hostname.toLowerCase().replace(/^www\./, "");
      return siteHost === hostname;
    } catch {
      return false;
    }
  });

  return prefixProperty ?? null;
}