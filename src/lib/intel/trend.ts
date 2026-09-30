/**
 * Trend analysis over the daily page snapshots.
 *
 * A single Search Console number is nearly useless on its own. "42 clicks" tells
 * you nothing; "42 clicks, down from 61 last month" tells you whether the work
 * is working. This module turns the snapshot history into that comparison.
 *
 * Pure functions over plain objects, so the logic is testable without a
 * database and the queries stay in the service layer.
 */

export interface DailyMetric {
  /** ISO date, YYYY-MM-DD. */
  date: string;
  clicks: number;
  impressions: number;
  position: number;
  ctr: number;
}

export const Direction = {
  IMPROVING: "IMPROVING",
  DECLINING: "DECLINING",
  FLAT: "FLAT",
  /** Not enough data to say anything honest. */
  UNKNOWN: "UNKNOWN",
} as const;

export type Direction = (typeof Direction)[keyof typeof Direction];

export interface Trend {
  direction: Direction;
  /**
   * Percentage change in *median daily* clicks between the two windows.
   * Median, not total — see `computeTrend` for why a sum is too fragile.
   */
  clickChangePercent: number | null;
  /** Percentage change in median daily impressions. */
  impressionChangePercent: number | null;
  /** Change in average position. Positive means improved (moved up). */
  positionChange: number | null;
  /** Days of data actually present. */
  dataPoints: number;
  /** Short human-readable summary, e.g. "up 18% over 4 weeks". */
  summary: string;
}

/**
 * Below this many days we refuse to call a direction.
 *
 * Search Console data is lumpy — weekends, bot traffic and Google updates make
 * any single week look like a trend. Calling a two-day movement "IMPROVING" is
 * how a tool convinces a client that their unmeasured work fixed something.
 */
export const MIN_DAYS_FOR_TREND = 14;

/** Movements smaller than this are treated as noise. */
const FLAT_THRESHOLD_PERCENT = 5;

/**
 * Summarise a daily series.
 *
 * Compares the most recent `windowSize` days against the `windowSize` before
 * that, using medians of daily values so a single outlier day cannot decide the
 * verdict.
 */
export function computeTrend(
  series: DailyMetric[],
  windowSize = 14,
): Trend {
  // Sort ascending by date so the tail is genuinely the most recent.
  const sorted = [...series].sort((a, b) => a.date.localeCompare(b.date));
  const dataPoints = sorted.length;

  if (sorted.length < MIN_DAYS_FOR_TREND) {
    return {
      direction: Direction.UNKNOWN,
      clickChangePercent: null,
      impressionChangePercent: null,
      positionChange: null,
      dataPoints,
      summary: `Not enough history yet (${dataPoints} day${dataPoints === 1 ? "" : "s"}).`,
    };
  }

  const recent = sorted.slice(-windowSize);
  const prior = sorted.slice(-windowSize * 2, -windowSize);

  // A single prior day is a valid comparison, but the guard below needs a
  // meaningful baseline.
  if (prior.length === 0) {
    return {
      direction: Direction.UNKNOWN,
      clickChangePercent: null,
      impressionChangePercent: null,
      positionChange: null,
      dataPoints,
      summary: "Not enough history to compare against a prior period.",
    };
  }

  // Median daily values, not window sums. A single day of 1,000 clicks — a
  // news mention, a bot spike, a data anomaly — would swing a 14-day sum by
  // 700% and let us declare IMPROVING off one outlier. The median ignores it,
  // while a genuine sustained doubling still moves it.
  const recentClicks = median(recent.map((day) => day.clicks));
  const priorClicks = median(prior.map((day) => day.clicks));
  const recentImpressions = median(recent.map((day) => day.impressions));
  const priorImpressions = median(prior.map((day) => day.impressions));

  const clickChangePercent = percentChange(priorClicks, recentClicks);
  const impressionChangePercent = percentChange(priorImpressions, recentImpressions);

  // Weighted by impressions so a single high-impression day does not drag the
  // average around.
  const recentPosition = weightedAverage(recent);
  const priorPosition = weightedAverage(prior);
  const positionChange =
    Number.isFinite(recentPosition) && Number.isFinite(priorPosition)
      ? priorPosition - recentPosition
      : null;

  const direction = decideDirection(clickChangePercent, impressionChangePercent, positionChange);

  return {
    direction,
    clickChangePercent,
    impressionChangePercent,
    positionChange,
    dataPoints,
    summary: describe(direction, clickChangePercent, impressionChangePercent, windowSize),
  };
}

function sum(series: DailyMetric[], key: "clicks" | "impressions"): number {
  return series.reduce((total, day) => total + day[key], 0);
}

/** Median of a numeric array. Returns 0 for an empty array. */
function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);

  return sorted.length % 2 === 0
    ? ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2
    : (sorted[middle] ?? 0);
}

function weightedAverage(series: DailyMetric[]): number {
  const totalImpressions = sum(series, "impressions");
  if (totalImpressions === 0) {
    // No impressions means no meaningful position. Fall back to a plain mean so
    // the comparison does not divide by zero.
    const mean = series.reduce((total, day) => total + day.position, 0) / series.length;
    return mean;
  }

  const weighted = series.reduce(
    (total, day) => total + day.position * day.impressions,
    0,
  );
  return weighted / totalImpressions;
}

/**
 * Percentage change from `before` to `after`.
 *
 * Returns null when the baseline is zero: growing from 0 to 50 clicks is not
 * "infinite growth", and reporting it as such would be nonsense.
 */
export function percentChange(before: number, after: number): number | null {
  if (before === 0) return null;
  return ((after - before) / before) * 100;
}

function decideDirection(
  clickChange: number | null,
  impressionChange: number | null,
  positionChange: number | null,
): Direction {
  // Clicks are the outcome that matters, so they decide the verdict.
  if (clickChange !== null) {
    if (clickChange > FLAT_THRESHOLD_PERCENT) return Direction.IMPROVING;
    if (clickChange < -FLAT_THRESHOLD_PERCENT) return Direction.DECLINING;
  }

  // Falling impressions with flat clicks is still a decline: the page is being
  // shown less.
  if (impressionChange !== null && impressionChange < -FLAT_THRESHOLD_PERCENT) {
    return Direction.DECLINING;
  }

  // Position is the tie-breaker when clicks are too noisy to judge.
  if (clickChange === null && positionChange !== null) {
    if (positionChange > 0.5) return Direction.IMPROVING;
    if (positionChange < -0.5) return Direction.DECLINING;
  }

  return Direction.FLAT;
}

function describe(
  direction: Direction,
  clickChange: number | null,
  impressionChange: number | null,
  windowSize: number,
): string {
  const label = `${windowSize} days`;

  if (direction === Direction.FLAT) return `Flat over the last ${label}.`;

  const magnitude =
    clickChange !== null
      ? `${Math.abs(clickChange).toFixed(0)}%`
      : impressionChange !== null
        ? `${Math.abs(impressionChange).toFixed(0)}%`
        : null;

  if (magnitude === null) return `No change over the last ${label}.`;

  const word = direction === Direction.IMPROVING ? "up" : "down";
  const subject = clickChange !== null ? "clicks" : "impressions";

  return `Clicks ${word} ${magnitude} over ${label}.`;
}

/** Roll a list of per-page daily series into site-level daily totals. */
export function aggregateSiteSeries(
  byPage: { page: string; date: string; clicks: number; impressions: number; position: number; ctr: number }[],
): DailyMetric[] {
  const byDate = new Map<string, { clicks: number; impressions: number; weightedPosition: number; ctr: number }>();

  for (const row of byPage) {
    const entry = byDate.get(row.date) ?? {
      clicks: 0,
      impressions: 0,
      weightedPosition: 0,
      ctr: 0,
    };

    entry.clicks += row.clicks;
    entry.impressions += row.impressions;
    entry.weightedPosition += row.position * row.impressions;
    entry.ctr += row.ctr * row.impressions;

    byDate.set(row.date, entry);
  }

  return [...byDate.entries()]
    .map(([date, entry]) => ({
      date,
      clicks: entry.clicks,
      impressions: entry.impressions,
      position:
        entry.impressions > 0
          ? entry.weightedPosition / entry.impressions
          : 0,
      ctr: entry.impressions > 0 ? entry.ctr / entry.impressions : 0,
    }))
    .sort((a, b) => a.date.localeCompare(b.date));
}