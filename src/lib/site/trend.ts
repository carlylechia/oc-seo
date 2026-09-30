import { prisma } from "@/lib/db";
import {
  computeTrend,
  aggregateSiteSeries,
  Direction,
  type Trend,
  type DailyMetric,
} from "@/lib/intel/trend";

/**
 * Reads the snapshot time series and turns it into something a human can act on.
 *
 * The database work lives here so the trend maths stays pure and tested.
 */

function toIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Site-level trend, plus the most recent and previous total for context. */
export interface SiteTrendReport {
  trend: Trend;
  /** Most recent 30 days of daily totals, oldest first. */
  series: DailyMetric[];
  recentClicks: number;
  recentImpressions: number;
}

export async function loadSiteTrend(
  siteId: string,
  days = 60,
): Promise<SiteTrendReport | null> {
  const since = new Date();
  since.setUTCDate(since.getUTCDate() - days);
  since.setUTCHours(0, 0, 0, 0);

  const snapshots = await prisma.pageSnapshot.findMany({
    where: { siteId, date: { gte: since } },
    select: { page: true, date: true, clicks: true, impressions: true, position: true, ctr: true },
    orderBy: { date: "asc" },
  });

  if (snapshots.length === 0) return null;

  const series = aggregateSiteSeries(
    snapshots.map((row) => ({
      page: row.page,
      date: toIsoDate(row.date),
      clicks: row.clicks,
      impressions: row.impressions,
      position: row.position,
      ctr: row.ctr,
    })),
  );

  return {
    trend: computeTrend(series),
    series,
    recentClicks: series.slice(-14).reduce((sum, day) => sum + day.clicks, 0),
    recentImpressions: series.slice(-14).reduce((sum, day) => sum + day.impressions, 0),
  };
}

/** Per-page trend, for the pages that appear in current opportunities. */
export async function loadPageTrends(
  siteId: string,
  pages: string[],
  days = 60,
): Promise<Map<string, Trend>> {
  const unique = [...new Set(pages)];
  if (unique.length === 0) return new Map();

  const since = new Date();
  since.setUTCDate(since.getUTCDate() - days);
  since.setUTCHours(0, 0, 0, 0);

  const snapshots = await prisma.pageSnapshot.findMany({
    where: { siteId, page: { in: unique }, date: { gte: since } },
    select: { page: true, date: true, clicks: true, impressions: true, position: true, ctr: true },
    orderBy: { date: "asc" },
  });

  const byPage = new Map<string, DailyMetric[]>();
  for (const row of snapshots) {
    const list = byPage.get(row.page) ?? [];
    list.push({
      date: toIsoDate(row.date),
      clicks: row.clicks,
      impressions: row.impressions,
      position: row.position,
      ctr: row.ctr,
    });
    byPage.set(row.page, list);
  }

  const trends = new Map<string, Trend>();
  for (const [page, series] of byPage) {
    trends.set(page, computeTrend(series));
  }
  return trends;
}

/** Health of the most recent sync, for the staleness banner. */
export interface SyncHealth {
  status: "ok" | "stale" | "failed" | "never";
  lastRunAt: Date | null;
  message: string;
}

/** Beyond this, the data is too old to present as current. */
export const STALE_AFTER_DAYS = 3;

export async function loadSyncHealth(siteId: string): Promise<SyncHealth> {
  const latest = await prisma.syncRun.findFirst({
    where: { siteId },
    orderBy: { startedAt: "desc" },
    select: { status: true, startedAt: true, error: true, rowsFetched: true },
  });

  if (!latest) {
    return {
      status: "never",
      lastRunAt: null,
      message: "No sync has run yet.",
    };
  }

  if (latest.status === "FAILED") {
    return {
      status: "failed",
      lastRunAt: latest.startedAt,
      message: `Last sync failed: ${latest.error ?? "unknown error"}`,
    };
  }

  const ageDays = (Date.now() - latest.startedAt.getTime()) / 86_400_000;
  if (ageDays > STALE_AFTER_DAYS) {
    return {
      status: "stale",
      lastRunAt: latest.startedAt,
      message: `Last successful sync was ${Math.floor(ageDays)} days ago. Numbers below may be out of date.`,
    };
  }

  return {
    status: "ok",
    lastRunAt: latest.startedAt,
    message: `${latest.rowsFetched.toLocaleString()} rows pulled ${latest.startedAt.toLocaleString()}.`,
  };
}

export { Direction };
