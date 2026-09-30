/**
 * Expected click-through rate by SERP position.
 *
 * These are the widely-replicated aggregate figures for Google organic results
 * (First Page Sage / Advanced Web Ranking studies). They are averages across
 * industries, not a law: a query with a rich snippet or AI Overview will
 * deviate sharply. Treat them as a baseline for *relative* comparison —
 * "this page underperforms position 8 by 3x" is the signal, not "position 8
 * always gets 2.9%".
 *
 * Index is 0-based (0 = position 1).
 */
export const EXPECTED_CTR_BY_POSITION: readonly number[] = [
  0.274, // 1
  0.157, // 2
  0.11, // 3
  0.084, // 4
  0.061, // 5
  0.046, // 6
  0.036, // 7
  0.029, // 8
  0.024, // 9
  0.019, // 10
  0.015, // 11
  0.013, // 12
  0.011, // 13
  0.01, // 14
  0.009, // 15
  0.008, // 16
  0.007, // 17
  0.006, // 18
  0.006, // 19
  0.005, // 20
];

/**
 * Expected CTR for a 1-based position, interpolated and floored outside the
 * table. Positions beyond 20 flatten toward the last known value rather than
 * continuing to decay, because measurement noise dominates down there.
 */
export function expectedCtr(position: number): number {
  if (!Number.isFinite(position) || position < 1) return 0;

  const last = EXPECTED_CTR_BY_POSITION[EXPECTED_CTR_BY_POSITION.length - 1] ?? 0;
  if (position > EXPECTED_CTR_BY_POSITION.length) return last;

  // Average position is fractional (2.3, 4.7) because Search Console reports an
  // impression-weighted mean. Interpolate linearly rather than flooring, or a
  // page at 2.9 is treated as position 2 and overstated.
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  const lowerValue = EXPECTED_CTR_BY_POSITION[lower - 1] ?? 0;
  if (lower === upper) return lowerValue;

  const upperValue = EXPECTED_CTR_BY_POSITION[upper - 1] ?? lowerValue;
  const weight = position - lower;
  return lowerValue + (upperValue - lowerValue) * weight;
}

/** Below this, a page is effectively absent and CTR comparisons are noise. */
export const MIN_MEANINGFUL_IMPRESSIONS = 20;

/** Beyond this, CTR optimisation has no realistic ceiling worth targeting. */
export const TOP_PAGE_CUTOFF = 5;