/**
 * A single global rate limiter for third-party requests.
 *
 * ## Why a hand-rolled one
 *
 * The obvious alternative is to add a dependency, and that is the wrong trade
 * here. This exists because one grey-area source must not be capable of firing
 * thousands of requests, and it needs to be *provably* bounded rather than
 * bounded in practice. A dependency doing that job would be a few hundred
 * kilobytes and a supply-chain surface, in exchange for functionality that fits
 * in fifty lines.
 *
 * ## Scope
 *
 * Module-level, so it is shared across every caller in the process. On a
 * serverless platform each instance gets its own counter, which means the real
 * ceiling is `limit x instances` rather than `limit`. That is the wrong direction
 * to be wrong in, so the limits here are set as a per-instance politeness bound
 * rather than as the enforcement mechanism — see the note in `suggest.ts` on why
 * this source is opt-in per operator in the first place.
 */

export class RateLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RateLimitError";
  }
}

interface Bucket {
  /** When the bucket refills completely. */
  resetAt: number;
  /** Requests consumed in the current window. */
  used: number;
}

const buckets = new Map<string, Bucket>();

export interface LimitOptions {
  /** Maximum requests inside the window. */
  max: number;
  /** Window length in milliseconds. */
  windowMs: number;
}

/**
 * The single limit applied to every grey-area source.
 *
 * Deliberately slow: 20 requests a minute is enough for a human to expand a few
 * seeds and not enough to look like an automated user of a free endpoint.
 */
export const SUGGEST_LIMIT: LimitOptions = { max: 20, windowMs: 60_000 };

/**
 * Run `fn` if the bucket has capacity.
 *
 * Throws `RateLimitError` rather than queueing. Queuing a 34-request expansion
 * behind a rate limit turns an operator action into an unbounded wait, and the
 * caller can decide to stop instead.
 */
export async function rateLimited<T>(
  fn: () => Promise<T>,
  options: LimitOptions = SUGGEST_LIMIT,
): Promise<T> {
  const now = Date.now();
  const bucket = buckets.get("suggest");

  if (!bucket || now >= bucket.resetAt) {
    buckets.set("suggest", { resetAt: now + options.windowMs, used: 1 });
    return fn();
  }

  if (bucket.used >= options.max) {
    const waitMs = bucket.resetAt - now;
    throw new RateLimitError(
      `Rate limit reached (${options.max} per ${options.windowMs}ms). Retry in ${Math.ceil(waitMs / 1000)}s.`,
    );
  }

  bucket.used += 1;
  return fn();
}

/**
 * How many requests remain. Exposed so a caller can refuse before attempting,
 * rather than discovering the limit halfway through an expansion.
 */
export function remaining(options: LimitOptions = SUGGEST_LIMIT): number {
  const bucket = buckets.get("suggest");
  if (!bucket || Date.now() >= bucket.resetAt) return options.max;
  return Math.max(0, options.max - bucket.used);
}

/** Test-only. Clears all buckets so one test cannot throttle the next. */
export function resetRateLimits(): void {
  buckets.clear();
}
