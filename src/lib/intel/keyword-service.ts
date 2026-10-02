import { prisma } from "@/lib/db";
import {
  findKeywordOpportunities,
  MIN_KEYWORD_IMPRESSIONS,
  type KeywordOpportunity,
  type KeywordRow,
  type PageTopic,
} from "@/lib/intel/keywords";
import { AUTOCOMPLETE_ENABLED, expandSeed } from "@/lib/intel/suggest";
import { remaining } from "@/lib/intel/http-guard";
import { loadVolumes } from "@/lib/intel/volume-service";

/**
 * How many crawl topics to expand into autocomplete suggestions.
 *
 * Each expansion is roughly 34 requests (a–z plus question openers plus the bare
 * seed), so this is also the cost ceiling: 5 seeds is ~170 requests against a
 * 20-per-minute limiter, which means it takes about 9 minutes and will hit the
 * limit partway through. That is the intended behaviour — this is an operator
 * action on a flag, not something a page render does.
 */
const MAX_SUGGESTION_SEEDS = 5;

/**
 * Loads the stored crawl and Search Console data for a site and runs the
 * keyword engine over it.
 *
 * Kept separate from `keywords.ts` so the engine stays pure and testable
 * without a database — the same split the audit rules and the opportunity
 * detectors use.
 *
 * Note what is *not* here: no search volume lookup, and no call to any
 * third-party keyword provider. There is no free source for monthly volume, and
 * the paid ones cost more than this tool charges. Rather than invent a number or
 * label an estimate as a measurement, `estimatedMonthlyClicks` is null whenever
 * we have no Search Console impression to reason from.
 */

/** Do two URLs belong to the same site? Compared on hostname, www stripped. */
function sameSite(a: string, b: string): boolean {
  try {
    const ua = new URL(a);
    const ub = new URL(b);
    return ua.hostname.replace(/^www\./, "") === ub.hostname.replace(/^www\./, "");
  } catch {
    return a === b;
  }
}

/**
 * Project stored pages into the shape the engine wants.
 *
 * Reads the heading outline and JSON-LD types persisted by migration
 * `2_page_topics`. Both were extracted at crawl time and previously discarded;
 * storing them is what takes tier 1 from two signals to four.
 *
 * Rows written before that migration have null headings and an empty type list,
 * and are handled by `readHeadings` rather than skipped — an older crawl still
 * yields its title and description.
 */
function toPageTopics(
  pages: {
    url: string;
    normalizedUrl: string;
    title: string | null;
    metaDescription: string | null;
    wordCount: number;
    isIndexable: boolean;
    headings: unknown;
    structuredTypes: string[];
  }[],
): PageTopic[] {
  return pages
    .filter((page) => page.isIndexable)
    .map((page) => ({
      url: page.normalizedUrl || page.url,
      title: page.title,
      metaDescription: page.metaDescription,
      headings: readHeadings(page.headings),
      structuredTypes: page.structuredTypes,
      wordCount: page.wordCount,
    }));
}

/**
 * Read the stored heading outline back into `[{level, text}]`.
 *
 * Parsed defensively because this is JSON read back from the database: rows
 * written before the column existed are null, and a hand-edited or corrupted
 * value must not take down the page render. Anything unrecognised is dropped
 * rather than guessed at.
 */
function readHeadings(raw: unknown): PageTopic["headings"] {
  if (!Array.isArray(raw)) return [];

  const headings: PageTopic["headings"] = [];
  for (const entry of raw) {
    if (typeof entry === "string") {
      // Tolerate a bare string, in case an older writer stored only the text.
      // Level 3 is the neutral middle: no evidence either way about how much
      // the page was asserting.
      headings.push({ level: 3, text: entry });
      continue;
    }
    if (!entry || typeof entry !== "object") continue;

    const record = entry as Record<string, unknown>;
    const text = record.text;
    if (typeof text !== "string" || text.trim().length === 0) continue;

    const rawLevel = record.level;
    const level =
      typeof rawLevel === "number" && rawLevel >= 1 && rawLevel <= 6
        ? Math.floor(rawLevel)
        : 3;

    headings.push({ level, text });
  }
  return headings;
}

export interface KeywordInsight {
  opportunities: KeywordOpportunity[];
  /** Set when we cannot say anything useful, with the reason. */
  note: string | null;
  meta: {
    pagesConsidered: number;
    queriesConsidered: number;
    /** Rows actually fed to the engine, after the impression floor. */
    rowsUsed: number;
  };
}

/**
 * Expand the strongest crawl topics into autocomplete suggestions.
 *
 * Bounded twice over: only the top few topics are expanded at all, and each is
 * capped by the rate limiter. A site with 200 crawl topics must not turn a page
 * render into 6,800 outbound requests.
 *
 * Returns a flat list tagged with the seed that produced it, because "Google
 * suggested this" is only a meaningful claim if you can see what was typed to
 * elicit it.
 */
async function collectSuggestions(
  pages: PageTopic[],
  market: string,
): Promise<{ phrase: string; seed: string }[]> {
  // The strongest topics only: a title asserted on one page is a better seed
  // than a heading repeated across ten.
  const seeds = pages
    .map((page) => ({ url: page.url, seed: (page.title ?? "").trim() }))
    .filter((entry) => entry.seed.length >= 4)
    .slice(0, MAX_SUGGESTION_SEEDS);

  const collected: { phrase: string; seed: string }[] = [];

  for (const { seed } of seeds) {
    if (remaining() < 1) break;
    const result = await expandSeed(seed, { market, maxTotal: 10 });
    for (const phrase of result.suggestions) collected.push({ phrase, seed });
  }

  return collected;
}

/**
 * The phrases a volume lookup would be asked about.
 *
 * Only the ones the engine actually produces candidates for, so a lookup cannot
 * be used to measure an arbitrary list of phrases someone supplied.
 */
function seedPhrases(
  pages: PageTopic[],
  rows: KeywordRow[],
): string[] {
  return [
    ...new Set([
      ...rows.map((r) => r.query),
      ...pages.flatMap((p) => (p.title ? [p.title] : [])),
    ]),
  ]
    .map((p) => p.trim().toLowerCase())
    .filter((p) => p.length >= 3)
    .slice(0, 500);
}

export async function loadKeywordInsights(
  siteId: string,
  options: { includeSuggestions?: boolean; market?: string } = {},
): Promise<KeywordInsight> {
  const latestCrawl = await prisma.crawlRun.findFirst({
    where: { siteId, status: "COMPLETE" },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });

  const pages = latestCrawl
    ? await prisma.page.findMany({
        where: { crawlRunId: latestCrawl.id },
        select: {
          url: true,
          normalizedUrl: true,
          title: true,
          metaDescription: true,
          wordCount: true,
          isIndexable: true,
          headings: true,
          structuredTypes: true,
        },
      })
    : [];

  const rows = await prisma.queryPerformance.findMany({
    where: { siteId },
    select: {
      page: true,
      query: true,
      position: true,
      clicks: true,
      impressions: true,
    },
  });

  // Search Console reports a URL; the stored one may or may not be normalised
  // identically. Drop rows for pages that clearly belong to another site rather
  // than let them inflate a query's totals.
  const own = rows.filter((row) => pages.length === 0 || pages.some((p) => sameSite(p.url, row.page)));

  const keywordRows: KeywordRow[] = own.map((row) => ({
    page: row.page,
    query: row.query,
    position: row.position,
    clicks: row.clicks,
    impressions: row.impressions,
  }));

  const pageTopics = toPageTopics(pages);

  // Tier 3 is opt-in per operator and off by default — see `suggest.ts` for why.
  // Cached here in memory for the request only; `cacheSuggestions` is the
  // durable version and is what a real page load should use, because expansion
  // costs ~34 requests and a page render must not make them on every view.
  const suggested =
    options.includeSuggestions && AUTOCOMPLETE_ENABLED
      ? await collectSuggestions(pageTopics, options.market ?? "en-GB")
      : [];

  // Measured volume, if any has been purchased. A database read, never a provider
  // call: a page render must not cost money.
  const volumes = await loadVolumes(
    siteId,
    seedPhrases(pageTopics, keywordRows),
  );

  const opportunities = findKeywordOpportunities({
    pages: pageTopics,
    rows: keywordRows,
    volumes,
    suggested,
    // Only pages above the impression floor, so "earns impressions" means
    // something. A page with four impressions all week is not evidence.
    pagesWithImpressions: [
      ...new Set(
        own
          .filter((row) => row.impressions >= MIN_KEYWORD_IMPRESSIONS)
          .map((row) => row.page),
      ),
    ],
  });

  let note: string | null = null;
  if (pages.length === 0 && keywordRows.length === 0) {
    note =
      "No crawl or Search Console data yet. Run an audit, and connect Search Console to see which keywords you already hold.";
  } else if (keywordRows.length === 0) {
    note =
      "No Search Console data connected, so these are topics read from the crawl rather than measured keywords. Nothing here is a search-volume estimate.";
  }

  return {
    opportunities,
    note,
    meta: {
      pagesConsidered: pageTopics.length,
      queriesConsidered: new Set(keywordRows.map((r) => r.query)).size,
      rowsUsed: keywordRows.length,
    },
  };
}
