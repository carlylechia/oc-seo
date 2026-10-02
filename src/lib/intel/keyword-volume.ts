/**
 * Keyword volume — the one source in this product that costs money.
 *
 * ## Why a provider seam
 *
 * Everything else here is free and first-party. Search volume is not available
 * from Google without an active Ads account, and the providers that proxy it
 * start around $50. So this is optional, metered, and must degrade to *nothing*
 * rather than to an invented number.
 *
 * The contract is therefore deliberately blunt: a provider either returns a
 * measurement or returns null. There is no default, no estimate, no interpolation
 * and no fallback. A phrase we cannot measure says so.
 *
 * ## Pricing and batching
 *
 * DataForSEO sells a *task*, not a keyword: $0.06 for up to 1,000 phrases in one
 * request. Asking one phrase at a time would cost 1,000x more for the same data,
 * so batching is not an optimisation here — it is the whole unit economics. The
 * largest provider (`Provider.maxBatchSize`) is read by the caller for exactly
 * this reason.
 *
 * ## Which provider
 *
 * DataForSEO proxies Google's own Keyword Planner, so the figures are Google's
 * and not someone's model of Google. The free alternative — creating an Ads
 * account with token spend to read the API directly — was rejected: it means
 * operating a Google Ads account to serve a feature, and the ranges it returns
 * without real spend are useless for ranking decisions.
 */

export interface VolumeMeasurement {
  phrase: string;
  /** Average monthly searches. Null when the provider has no figure. */
  volume: number | null;
  /** 0-100 paid competition. */
  competition: number | null;
  /** Cost per click. Null when unknown. */
  cpc: number | null;
}

export interface VolumeRequest {
  phrases: string[];
  /** BCP-47 market, e.g. "en-GB". Volume without a market is meaningless. */
  market: string;
}

export interface VolumeProvider {
  readonly name: string;
  /** How many phrases the caller should send in one call. */
  readonly maxBatchSize: number;
  /**
   * Returns a result object rather than a bare array, so a failure can say why.
   * A rejected fetch that surfaced as an empty list would be indistinguishable
   * from "this provider has no data for any of these phrases", and the caller
   * would cache that emptiness as if it were data.
   */
  fetch(request: VolumeRequest): Promise<VolumeProviderResult>;
}

export interface VolumeProviderResult {
  ok: boolean;
  measurements: VolumeMeasurement[];
  /** Set when the call failed. Shown to the operator, never to a customer. */
  reason?: string;
}

/** No provider configured. The normal state until one is. */
class NullProvider implements VolumeProvider {
  readonly name = "none";
  readonly maxBatchSize = 0;

  async fetch(_request: VolumeRequest): Promise<VolumeProviderResult> {
    return {
      ok: false,
      measurements: [],
      reason:
        "No keyword-volume provider is configured, so no volume figures are available.",
    };
  }
}

/**
 * DataForSEO, proxying Google's Keyword Planner.
 *
 * Uses the Live (synchronous) endpoint. Standard mode is cheaper but queues for
 * one to three hours, which is unusable in a page render; Live costs $0.09 per
 * 1,000 phrases against $0.06, and at this scale the difference is cents.
 */
class DataForSeoProvider implements VolumeProvider {
  readonly name = "dataforseo";
  readonly maxBatchSize = 1000;

  constructor(
    private readonly credentials: string,
    private readonly locationCode: number,
  ) {}

  /**
   * One batch. Splitting is handled by the caller in `fetchVolumes`, not here,
   * because the price is per task and that is a property of the whole system
   * rather than of this one provider — a provider that received an oversized
   * batch would simply have it rejected, at our cost.
   */
  async fetch({
    phrases,
    market: _market,
  }: VolumeRequest): Promise<VolumeProviderResult> {
    if (phrases.length === 0) {
      return { ok: true, measurements: [] };
    }

    const response = await fetch(
      "https://api.dataforseo.com/v3/keywords_data/google_ads/search_volume/live",
      {
        method: "POST",
        headers: {
          authorization: `Basic ${this.credentials}`,
          "content-type": "application/json",
        },
        body: JSON.stringify([
          { keywords: phrases, location_code: this.locationCode },
        ]),
      },
    );

    if (!response.ok) {
      const body = await response.text();
      return {
        ok: false,
        measurements: [],
        // Truncated: a provider error page can be very long and may echo the
        // credential. Enough to diagnose, not enough to leak.
        reason: `Provider rejected the request (HTTP ${response.status}): ${body.slice(0, 180)}`,
      };
    }

    const body = (await response.json()) as unknown;
    return { ok: true, measurements: readDataForSeoResponse(body, phrases) };
  }
}

/**
 * Pull the figures out of a DataForSEO response.
 *
 * Parsed defensively: this is a third-party payload with a documented shape, and
 * an undocumented one is exactly what gets mistaken for "no data" when a field
 * moves. Every field is optional in our own type, so a missing one becomes null
 * rather than a crash or a zero.
 */
export function readDataForSeoResponse(
  body: unknown,
  requested: string[],
): VolumeMeasurement[] {
  const out: VolumeMeasurement[] = [];

  // Not an early return. Every code path below ends by adding a null row for
  // each requested phrase the payload did not mention, including the path where
  // the payload is not even an array. Bailing out early would hand the caller an
  // empty list for a malformed response, which is indistinguishable from "this
  // provider has no data" — and that gets cached as if it were a measurement.
  if (Array.isArray(body)) {
    for (const envelope of body) {
      if (!envelope || typeof envelope !== "object") continue;
      const tasks = (envelope as Record<string, unknown>).tasks;
      if (!Array.isArray(tasks)) continue;

      for (const task of tasks) {
        if (!task || typeof task !== "object") continue;
        const result = (task as Record<string, unknown>).result;
        if (!Array.isArray(result)) continue;

        for (const item of result) {
          if (!item || typeof item !== "object") continue;
          const record = item as Record<string, unknown>;

          const phrase = typeof record.keyword === "string" ? record.keyword : "";
          if (phrase === "") continue;

          out.push({
            phrase,
            // Absent, null, or -1 all mean "no figure". -1 is DataForSEO's
            // sentinel for absent; reading it as zero would invent a number.
            volume: normaliseNumber(record.search_volume),
            competition: normaliseCompetition(record.competition),
            cpc: normaliseMoney(record.cpc),
          });
        }
      }
    }
  }

  // Every requested phrase gets an answer, including the ones the provider had
  // no data for. The caller can then store one uniform row per phrase instead of
  // guessing which ones were omitted.
  const seen = new Set(out.map((m) => m.phrase.toLowerCase()));
  for (const phrase of requested) {
    if (seen.has(phrase.toLowerCase())) continue;
    out.push({ phrase, volume: null, competition: null, cpc: null });
  }

  return out;
}

/**
 * Coerce a provider number, treating every absent-value sentinel as unknown.
 *
 * `-1` is DataForSEO's "no data" for volume and CPC. Treating it as a figure
 * would show a keyword as having negative searches.
 */
function normaliseNumber(value: unknown): number | null {
  if (typeof value !== "number") return null;
  if (!Number.isFinite(value)) return null;
  if (value < 0) return null;
  return Math.round(value);
}

/**
 * CPC, which is money and must not be rounded.
 *
 * Sharing `normaliseNumber` turned £1.85 into £2 — a rounding error on a price,
 * which is the one kind of number this product should never quietly alter.
 */
function normaliseMoney(value: unknown): number | null {
  if (typeof value !== "number") return null;
  if (!Number.isFinite(value)) return null;
  if (value < 0) return null;
  return value;
}

/**
 * Competition arrives either as a 0-100 index or as a 0-1 float depending on the
 * field (`competition` vs `competition_index`), or as a label. Both numeric
 * scales are accepted and normalised to 0-100, because reading a 0.62 index as 1
 * out of 100 would make every keyword look effortless.
 */
function normaliseCompetition(value: unknown): number | null {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    const scaled = value > 0 && value <= 1 ? value * 100 : value;
    return Math.max(0, Math.min(100, Math.round(scaled)));
  }
  if (typeof value === "string") {
    const named: Record<string, number> = {
      low: 25,
      medium: 50,
      high: 75,
    };
    const mapped = named[value.toLowerCase()];
    return mapped ?? null;
  }
  return null;
}

/**
 * Location codes are DataForSEO's own taxonomy, not ISO. UK is 2820.
 *
 * Configurable because a business in Ireland should not silently receive UK
 * figures — the number would be wrong rather than absent, which is worse.
 */
const DEFAULT_LOCATION_CODE = 2820;

/**
 * Cached provider instance.
 *
 * `undefined` means "not built yet"; `null` means "deliberately set to none",
 * which is how the test seam disables it. The two states are distinct.
 */
let cached: VolumeProvider | undefined;

function getProvider(): VolumeProvider {
  if (cached) return cached;

  const login = process.env.DATAFORSEO_LOGIN;
  const password = process.env.DATAFORSEO_PASSWORD;

  cached =
    login && password
      ? new DataForSeoProvider(
          Buffer.from(`${login}:${password}`).toString("base64"),
          Number(process.env.DATAFORSEO_LOCATION_CODE ?? DEFAULT_LOCATION_CODE),
        )
      : new NullProvider();

  return cached;
}

/** Test seam. Passing null disables the provider entirely. */
export function setVolumeProvider(next: VolumeProvider | null): void {
  cached = next ?? undefined;
}

export async function fetchVolumes(
  request: VolumeRequest,
): Promise<VolumeProviderResult> {
  const provider = getProvider();

  // Short-circuit before contacting anyone. Not an optimisation: a task is priced
  // per request, so sending an empty one would spend money to be told nothing.
  if (request.phrases.length === 0) {
    return { ok: true, measurements: [] };
  }
  if (provider.maxBatchSize === 0) {
    return provider.fetch(request);
  }

  try {
    const measurements: VolumeMeasurement[] = [];

    for (let i = 0; i < request.phrases.length; i += provider.maxBatchSize) {
      const batch = request.phrases.slice(i, i + provider.maxBatchSize);
      const result = await provider.fetch({ ...request, phrases: batch });

      // Keep what already arrived. Re-running the whole list after a mid-way
      // failure would pay twice for the batches that succeeded.
      measurements.push(...result.measurements);

      if (!result.ok) {
        return { ok: false, measurements, reason: result.reason };
      }
    }

    return { ok: true, measurements };
  } catch (error) {
    return {
      ok: false,
      measurements: [],
      reason:
        error instanceof Error ? error.message : "Volume provider threw an error.",
    };
  }
}

export function isVolumeConfigured(): boolean {
  return Boolean(process.env.DATAFORSEO_LOGIN && process.env.DATAFORSEO_PASSWORD);
}
