import { prisma } from "@/lib/db";
import { fetchVolumes, isVolumeConfigured } from "@/lib/intel/keyword-volume";
import { getPlan } from "@/lib/pricing";
import type { KeywordVolumeInput } from "@/lib/intel/keywords";

/**
 * Measuring and caching keyword volume.
 *
 * ## Why this is a separate action rather than automatic
 *
 * Volume costs money — about $0.06 per 1,000 phrases — so it must not fire on a
 * page render. An operator asks for it, it runs once, and the result is stored.
 *
 * ## The cache is the point
 *
 * Google's own figure only changes monthly. Re-asking for a phrase we already
 * hold spends money to get the same answer, so a measurement younger than
 * [`VOLUME_TTL_DAYS`] is reused without touching the provider. At 300 phrases
 * that is the difference between six cents a month and six cents a page view.
 */

/** Google's keyword data refreshes monthly. Re-measuring weekly buys nothing. */
export const VOLUME_TTL_DAYS = 25;

/** Guard against a runaway list if the engine ever returns thousands. */
const MAX_PHRASES_PER_REQUEST = 900;

export interface MeasureResult {
  ok: boolean;
  /** How many phrases were actually sent to the provider. */
  requested: number;
  /** How many were served from cache without spending anything. */
  cached: number;
  /** How many came back with an actual number. */
  measured: number;
  reason?: string;
}

function key(phrase: string): string {
  return phrase.trim().toLowerCase();
}

/**
 * Load stored metrics for these phrases, without contacting anyone.
 *
 * Safe to call on a page render: with no provider configured this returns an
 * empty map and the UI simply shows no volume.
 */
export async function loadVolumes(
  siteId: string,
  phrases: string[],
): Promise<Map<string, KeywordVolumeInput>> {
  if (phrases.length === 0) return new Map();

  const rows = await prisma.keywordMetric.findMany({
    where: { siteId, phrase: { in: phrases.map(key) } },
    select: { phrase: true, volume: true, competition: true, provider: true },
  });

  return new Map(
    rows.map((r) => [
      r.phrase,
      {
        phrase: r.phrase,
        volume: r.volume,
        competition: r.competition,
        provider: r.provider,
      },
    ]),
  );
}

/**
 * Measure a set of phrases, reusing anything fresh enough.
 *
 * Returns a count of what was spent rather than a boolean, because an operator
 * needs to see "380 cached, 20 measured" to know the bill.
 */
export async function measureVolumes(
  siteId: string,
  phrases: string[],
  market = "en-GB",
): Promise<MeasureResult> {
  const wanted = [...new Set(phrases.map(key).filter(Boolean))];
  if (wanted.length === 0) {
    return { ok: true, requested: 0, cached: 0, measured: 0 };
  }

  if (!isVolumeConfigured()) {
    return {
      ok: false,
      requested: 0,
      cached: 0,
      measured: 0,
      reason:
        "No keyword-volume provider is configured. Volume figures need a DataForSEO account; everything else in this tool works without one.",
    };
  }

  const cutoff = new Date(Date.now() - VOLUME_TTL_DAYS * 24 * 60 * 60 * 1000);

  const fresh = await prisma.keywordMetric.findMany({
    where: {
      siteId,
      phrase: { in: wanted },
      fetchedAt: { gte: cutoff },
    },
    select: { phrase: true },
  });
  const freshPhrases = new Set(fresh.map((r) => r.phrase));

  const stale = wanted
    .filter((p) => !freshPhrases.has(p))
    .slice(0, MAX_PHRASES_PER_REQUEST);

  if (stale.length === 0) {
    return { ok: true, requested: 0, cached: wanted.length, measured: 0 };
  }

  const result = await fetchVolumes({ phrases: stale, market });
  if (!result.ok) {
    return {
      ok: false,
      requested: stale.length,
      cached: wanted.length - stale.length,
      measured: 0,
      reason: result.reason,
    };
  }

  // Every requested phrase gets a row, including the ones with no figure. Storing
  // the nulls is what stops the same unmeasured phrase being re-requested forever
  // at the provider's expense.
  const provider = process.env.DATAFORSEO_LOGIN ? "dataforseo" : "none";

  await prisma.keywordMetric.createMany({
    data: result.measurements.map((m) => ({
      siteId,
      phrase: key(m.phrase),
      volume: m.volume,
      competition: m.competition,
      cpc: m.cpc,
      provider,
    })),
    skipDuplicates: true,
  });

  const measured = result.measurements.filter((m) => m.volume !== null).length;

  return {
    ok: true,
    requested: stale.length,
    cached: wanted.length - stale.length,
    measured,
  };
}

/**
 * Monthly allowance for the trial tier.
 *
 * The trial is deliberately not allowed to spend the operator's money on demand.
 * It can look at figures already measured; it cannot request new ones.
 */
export async function canRequestMeasurement(planId: string): Promise<boolean> {
  return getPlan(planId as never).limits.aiReportsPerMonth !== null;
}
