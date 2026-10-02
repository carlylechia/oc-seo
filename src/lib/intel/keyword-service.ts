import { prisma } from "@/lib/db";
import {
  findKeywordOpportunities,
  type KeywordOpportunity,
  type KeywordRow,
  type PageTopic,
} from "@/lib/intel/keywords";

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
 * `Page` does not persist headings or JSON-LD types — only a few scalar fields
 * — so this works from what is genuinely there: title, meta description and word
 * count. That is thinner than `PageFacts`, and the engine is written to cope:
 * a title and a description are the two strongest assertions a page makes about
 * its own subject.
 *
 * Storing headings would improve topic extraction and is the obvious next
 * change; see the note in the README.
 */
function toPageTopics(
  pages: {
    url: string;
    normalizedUrl: string;
    title: string | null;
    metaDescription: string | null;
    wordCount: number;
    isIndexable: boolean;
  }[],
): PageTopic[] {
  return pages
    .filter((page) => page.isIndexable)
    .map((page) => ({
      url: page.normalizedUrl || page.url,
      title: page.title,
      metaDescription: page.metaDescription,
      // Not persisted. Would be populated from PageFacts if the crawler stored
      // them; the engine treats headings as an optional signal.
      headings: [],
      structuredTypes: [],
      wordCount: page.wordCount,
    }));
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

export async function loadKeywordInsights(siteId: string): Promise<KeywordInsight> {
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
  const opportunities = findKeywordOpportunities({
    pages: pageTopics,
    rows: keywordRows,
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
