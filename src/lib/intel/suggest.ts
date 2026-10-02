/**
 * Tier 3 — keyword expansion from Google's own autocomplete.
 *
 * ## What this is
 *
 * The browser hits an undocumented JSON endpoint every time someone starts
 * typing, and it returns real query strings in Google's own order of
 * popularity. Expanding a seed with letter and question prefixes turns that into
 * a long-tail tree of what people actually typed.
 *
 * Unlike every other source in this tool, it is **not** measured SEO data and
 * must never be presented as such. It is what a search box suggested. That is
 * genuinely useful for discovering phrasing we would never guess, and useless
 * for volume, difficulty or anything else numeric.
 *
 * ## Why it is off by default
 *
 * Three reasons, and the first is not a technical one:
 *
 * 1. **Google's Terms of Service prohibit automated queries.** We are crawling
 *    a user's own sites already, which the robots.txt handling and the SSRF
 *    guards make defensible. Sending requests to Google on a schedule from every
 *    customer account is a different thing: it is using Google's infrastructure
 *    as a free API at our scale. That is the line the previous "hosted
 *    multi-tenant proxy" work crossed, and it is worth being consistent about it.
 * 2. **The endpoint is undocumented** and can change or rate-limit with no
 *    notice and no changelog.
 * 3. **The data is already covered, better, for most cases.** Tiers 1 and 2 read
 *    the customer's own Search Console and crawl. Tier 3 only adds value for
 *    long-tail phrasing the site has *not* ranked for, which is the one thing
 *    the other two cannot see.
 *
 * So: one operator opts in, it is cached hard, it is rate-limited, and it never
 * runs unattended for a customer. `ENABLE_KEYWORD_AUTOCOMPLETE=true` in the
 * environment turns it on.
 *
 * ## What it cannot do
 *
 * Return volumes. The endpoint has no numbers in it at all.
 */

import { z } from "zod";
import { rateLimited, RateLimitError } from "./http-guard";

export const AUTOCOMPLETE_ENABLED =
  process.env.ENABLE_KEYWORD_AUTOCOMPLETE === "true";

/**
 * Google's response is a 5-element tuple:
 * `[query, [suggestions], [offensive terms], [google URLs], [history query]]`
 *
 * Typed defensively rather than trusted. An undocumented endpoint is exactly the
 * kind of thing that changes shape without warning, and `JSON.parse` of a
 * changed shape must fail loudly here rather than become an empty array that
 * looks like "no keyword ideas".
 */
const SuggestResponseSchema = z.array(z.unknown());

const ENDPOINT = "https://suggestqueries.google.com/complete/search";

/** Ask for a region and language explicitly; the default is geo-inferred. */
const CLIENT = "firefox";

export interface SuggestOptions {
  /** Market, e.g. "en-GB". Must be explicit — the default depends on Google's geo-IP. */
  market: string;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export type SuggestResult =
  | { ok: true; suggestions: string[] }
  | { ok: false; reason: string };

/**
 * Fetch suggestions for one prefix.
 *
 * Returns a result object rather than throwing, because a single failed seed
 * should cost one missing branch and not abort a whole expansion. The caller
 * decides whether partial results are usable.
 */
export async function suggest(
  prefix: string,
  options: SuggestOptions,
): Promise<SuggestResult> {
  const trimmed = prefix.trim();
  // Google's endpoint rejects very short prefixes and returns nothing useful,
  // so ask for a token rather than firing 26 requests that cannot help.
  if (trimmed.length < 2) return { ok: true, suggestions: [] };

  const url = new URL(ENDPOINT);
  url.searchParams.set("client", CLIENT);
  url.searchParams.set("hl", options.market);
  // Lowercased: `en-GB` splits to "GB", and Google's country parameter is
  // conventionally a lowercase ISO code. It accepts either, but emitting "GB"
  // from an "en-GB" locale tag is the kind of inconsistency that becomes a
  // caching bug the first time a suggestion set comes back different.
  url.searchParams.set("gl", (options.market.split("-")[1] ?? "gb").toLowerCase());
  url.searchParams.set("q", trimmed);

  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    options.timeoutMs ?? 4000,
  );

  // Combine the caller's signal with our timeout. Spreading the caller's signal
  // into the fetch options instead would silently discard the timeout, because
  // two `signal` keys is a last-one-wins object literal — so a hung request would
  // have no deadline at all.
  const signal = options.signal
    ? AbortSignal.any([options.signal, controller.signal])
    : controller.signal;

  try {
    const response = await rateLimited(() =>
      fetch(url, {
        // Identifies us honestly rather than impersonating a browser. The
        // endpoint does not require the Chrome UA to work, and pretending to be
        // Chrome to get better service from an endpoint we are not authorised to
        // automate is the sort of thing that turns a grey area into a ban.
        headers: { "user-agent": "TechiaSEO/1.0 (+keyword-research)" },
        signal,
      }),
    );

    if (!response.ok) {
      return { ok: false, reason: `HTTP ${response.status}` };
    }

    const parsed: unknown = JSON.parse(await response.text());
    const tuple = SuggestResponseSchema.parse(parsed);

    const suggestions = tuple[1];
    if (!Array.isArray(suggestions)) {
      return {
        ok: false,
        reason: "Response shape changed: expected an array at index 1",
      };
    }

    return {
      ok: true,
      suggestions: suggestions.filter(
        (s): s is string => typeof s === "string" && s.trim().length > 0,
      ),
    };
  } catch (error) {
    if (error instanceof RateLimitError) {
      return { ok: false, reason: "rate limited" };
    }
    if (error instanceof Error && error.name === "AbortError") {
      return { ok: false, reason: "timed out" };
    }
    return { ok: false, reason: error instanceof Error ? error.message : "unknown" };
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Letters used to expand a seed.
 *
 * a–z, because that is how autocomplete expansion has always worked and it is
 * what produces the a/b/c variants. Zero–nine is skipped: numbers in a seed are
 * usually a price or a year, and expanding those produces near-duplicate
 * branches for no gain.
 */
const EXPANSION_PREFIXES = "abcdefghijklmnopqrstuvwxyz".split("");

/** Question openers, because these carry intent the bare keyword loses. */
const QUESTION_PREFIXES = ["how", "what", "why", "when", "where", "who", "can", "does"];

export interface ExpandOptions extends SuggestOptions {
  /** Stop after this many suggestions per prefix. Google's own cap. */
  perPrefix?: number;
  /** Hard ceiling on total suggestions, so one call cannot run away. */
  maxTotal?: number;
  onProgress?: (done: number, total: number) => void;
}

export interface ExpansionResult {
  /** De-duplicated, sorted longest-first so specific phrases survive a cap. */
  suggestions: string[];
  /** How many requests actually succeeded. */
  fetched: number;
  /** How many were attempted, including skipped prefixes. */
  attempted: number;
  /** Prefixes that produced nothing or failed. Expected, not an error. */
  missed: string[];
}

/**
 * Expand a seed into a long-tail tree.
 *
 * Sequential on purpose. Firing 34 requests at Google at once is exactly the
 * behaviour that gets an IP rate-limited, and the requests take ~200ms each so
 * the whole tree lands in a few seconds.
 */
export async function expandSeed(
  seed: string,
  options: ExpandOptions,
): Promise<ExpansionResult> {
  const perPrefix = options.perPrefix ?? 10;
  const maxTotal = options.maxTotal ?? 150;

  const found = new Map<string, string>();
  const missed: string[] = [];
  let fetched = 0;

  const plans: string[] = [
    seed,
    ...QUESTION_PREFIXES.map((q) => `${q} ${seed}`),
    ...EXPANSION_PREFIXES.map((letter) => `${letter} ${seed}`),
  ];

  for (const [index, prefix] of plans.entries()) {
    options.onProgress?.(index, plans.length);

    const result = await suggest(prefix, options);

    if (!result.ok) {
      missed.push(prefix);
      continue;
    }
    fetched += 1;

    for (const suggestion of result.suggestions.slice(0, perPrefix)) {
      const cleaned = suggestion.trim().toLowerCase();
      if (cleaned.length < 3) continue;
      // The suggestion always contains the seed as a prefix, but not as a
      // substring boundary. A site called "Acme" must not match "acupuncture".
      if (!cleaned.startsWith(`${seed.toLowerCase()} `) && cleaned !== seed.toLowerCase()) {
        continue;
      }
      found.set(cleaned, suggestion.trim());
    }

    if (found.size >= maxTotal) break;
  }

  const suggestions = [...found.values()]
    // Longest first: "affordable dental implants manchester" is more useful than
    // "affordable", and if a cap has to bite it should bite the short tail.
    .sort((a, b) => b.length - a.length)
    .slice(0, maxTotal);

  return {
    suggestions,
    fetched,
    attempted: plans.length,
    missed,
  };
}
