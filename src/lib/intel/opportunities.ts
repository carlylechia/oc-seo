import { z } from "zod";
import { expectedCtr, MIN_MEANINGFUL_IMPRESSIONS } from "./expected-ctr";

/**
 * One row of Search Console performance data, already aggregated per page+query.
 */
export const QueryPerformanceSchema = z.object({
  page: z.string().url(),
  query: z.string().min(1),
  position: z.number().positive(),
  clicks: z.number().int().nonnegative(),
  impressions: z.number().int().nonnegative(),
  ctr: z.number().min(0).max(1),
});
export type QueryPerformance = z.infer<typeof QueryPerformanceSchema>;

/**
 * The kinds of opportunity we can identify from first-party data alone.
 *
 * Deliberately narrow. Every type must be evidenceable from Search Console and
 * computable without a paid third-party provider, because that constraint is
 * what makes this tool affordable to run.
 */
export const OPPORTUNITY_TYPES = [
  /** Ranks on page 1 but clicks far below what the position should yield. */
  "CTR_DEFICIT",
  /** Ranks positions 5-20 with real impressions. One good push reaches page 1. */
  "STRIKING_DISTANCE",
  /** Several of our pages compete for the same query, splitting signals. */
  "CANNIBALISATION",
  /** High impressions, no meaningful clicks — a snippet or AI answer is eating us. */
  "ZERO_CLICK",
] as const;

export const OpportunityTypeSchema = z.enum(OPPORTUNITY_TYPES);
export type OpportunityType = (typeof OPPORTUNITY_TYPES)[number];

export const OpportunitySchema = z.object({
  type: OpportunityTypeSchema,
  /** 0-100. Comparable across types, so a client sees one ranked list. */
  score: z.number().min(0).max(100),
  title: z.string(),
  /** Why this matters, with the evidence. */
  rationale: z.string(),
  /** Concrete next action. Never vague: "rewrite the title to X". */
  action: z.string(),
  pages: z.array(z.string().url()),
  queries: z.array(z.string()),
  /** Monthly impressions across the affected queries. */
  impressions: z.number().int().nonnegative(),
  /** Monthly clicks currently earned. */
  clicks: z.number().int().nonnegative(),
  /**
   * Extra clicks per month if this were fixed. An estimate — surfaced so a
   * human can sanity-check it rather than trusting a black box.
   */
  estimatedMonthlyClicks: z.number().nonnegative(),
  /** Human-readable trace of the arithmetic. */
  basis: z.string(),
});
export type Opportunity = z.infer<typeof OpportunitySchema>;

function clamp(value: number, min = 0, max = 100): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Log-scaled impressions weight.
 *
 * Impressions span orders of magnitude (10 vs 10,000). A log curve keeps a
 * 10,000-impression page at position 8 above a 20-impression one without
 * letting volume alone dominate — which stops the report from being a list of
 * your three biggest pages and nothing else.
 */
function impressionWeight(impressions: number): number {
  if (impressions <= 0) return 0;
  // 10 -> ~0.3, 100 -> ~0.66, 1,000 -> 1.0, 10,000 -> ~1.33
  return Math.log10(impressions + 10) / Math.log10(1100);
}

function byPage(rows: QueryPerformance[]): Map<string, QueryPerformance[]> {
  const grouped = new Map<string, QueryPerformance[]>();
  for (const row of rows) {
    const list = grouped.get(row.page) ?? [];
    list.push(row);
    grouped.set(row.page, list);
  }
  return grouped;
}

function pageTotals(rows: QueryPerformance[]): { clicks: number; impressions: number } {
  return rows.reduce(
    (acc, row) => ({
      clicks: acc.clicks + row.clicks,
      impressions: acc.impressions + row.impressions,
    }),
    { clicks: 0, impressions: 0 },
  );
}

/** Impression-weighted average position. Naive averages mislead on long tails. */
function weightedPosition(rows: QueryPerformance[]): number {
  const totalImpressions = rows.reduce((sum, row) => sum + row.impressions, 0);
  if (totalImpressions === 0) return 0;

  const weighted = rows.reduce((sum, row) => sum + row.position * row.impressions, 0);
  return weighted / totalImpressions;
}

/**
 * CTR deficit: the cheapest win in SEO.
 *
 * If Google already ranks a page in the top 3 and people still do not click,
 * the problem is the title and description, not authority. Google has already
 * decided the page is relevant — we have earned equity and are failing to
 * convert it. This needs no content, no links, no waiting for a crawl.
 */
export function findCtrDeficits(rows: QueryPerformance[]): Opportunity[] {
  const opportunities: Opportunity[] = [];

  for (const [page, pageRows] of byPage(rows)) {
    const { clicks, impressions } = pageTotals(pageRows);
    if (impressions < MIN_MEANINGFUL_IMPRESSIONS) continue;

    const position = weightedPosition(pageRows);
    if (position > 5) continue;

    const actualCtr = clicks / impressions;
    const expected = expectedCtr(position);
    const deficit = expected - actualCtr;

    // Demand a meaningful relative shortfall; noise on small samples is large.
    if (deficit <= 0.02 || actualCtr >= expected * 0.7) continue;

    const potentialClicks = Math.round(impressions * expected);
    const uplift = potentialClicks - clicks;

    // Rewards the size of the recoverable gap and confidence in the position,
    // without letting a huge-impression low-position page outrank a smaller
    // page sitting at position 2.
    const severity = (deficit / expected) * 100;
    const positionBonus = (6 - position) * 6;
    const score = clamp(impressionWeight(impressions) * (severity * 0.55 + positionBonus));

    opportunities.push({
      type: "CTR_DEFICIT",
      score,
      title: "Ranks on page 1 but is not earning clicks",
      rationale:
        `This page averages position ${position.toFixed(1)} on ${impressions.toLocaleString()} impressions ` +
        `but converts at ${(actualCtr * 100).toFixed(1)}% CTR, where position ${position.toFixed(0)} ` +
        `typically converts at ${(expected * 100).toFixed(1)}%. Google is already choosing to show it.`,
      action:
        "Rewrite the title tag and meta description to match the search intent and lead with a " +
        "differentiator. This is the cheapest fix available: no new content, no links, no waiting for a crawl.",
      pages: [page],
      queries: [...pageRows]
        .sort((a, b) => b.impressions - a.impressions)
        .slice(0, 5)
        .map((row) => row.query),
      impressions,
      clicks,
      estimatedMonthlyClicks: Math.max(0, uplift),
      basis:
        `Expected CTR at position ${position.toFixed(1)} is ${(expected * 100).toFixed(1)}% ` +
        `(aggregate benchmark). Current CTR ${(actualCtr * 100).toFixed(1)}%. Recovering the gap on ` +
        `${impressions.toLocaleString()} impressions is about +${Math.max(0, uplift)} clicks/month.`,
    });
  }

  return opportunities;
}

/**
 * Striking distance: positions 5-20 with meaningful impressions.
 *
 * These pages are on page 2 for terms that already earn traffic. Moving them
 * over the line is a content-depth and authority problem, not a rewrite.
 */
export function findStrikingDistance(rows: QueryPerformance[]): Opportunity[] {
  const opportunities: Opportunity[] = [];

  for (const [page, pageRows] of byPage(rows)) {
    const { clicks } = pageTotals(pageRows);

    const inRange = pageRows.filter((row) => row.position >= 5 && row.position <= 20);
    if (inRange.length === 0) continue;

    const rangeImpressions = inRange.reduce((sum, row) => sum + row.impressions, 0);
    if (rangeImpressions < MIN_MEANINGFUL_IMPRESSIONS) continue;

    const rangePosition = weightedPosition(inRange);

    // Score rises as the average position approaches the page-1 line: a page at
    // position 6 is far closer to the win than one at position 19.
    const proximity = (20 - rangePosition) / 15;
    // Capped below 100 so striking distance never ties with a CTR deficit that
    // is worth more traffic. "One push from page 1" is valuable, but a title
    // rewrite on a page already at position 2 is a bigger, cheaper win, and the
    // ordering must reflect that.
    const score = clamp(impressionWeight(rangeImpressions) * (proximity * 55 + 25) * 0.85);

    opportunities.push({
      type: "STRIKING_DISTANCE",
      score,
      title: "One push from page 1",
      rationale:
        `This page ranks in positions 5-20 for ${inRange.length} queries, averaging position ` +
        `${rangePosition.toFixed(1)} on ${rangeImpressions.toLocaleString()} impressions. ` +
        "It already has the topical relevance to rank — it is competing for a small share of page 1.",
      action:
        "Deepen the content to fully answer the target queries, add comparison tables or examples " +
        "that outrank the current page-1 results, then build 3-5 relevant internal links to it from " +
        "your strongest pages. Re-check CTR after it reaches page 1.",
      pages: [page],
      queries: [...inRange]
        .sort((a, b) => b.impressions - a.impressions)
        .slice(0, 5)
        .map((row) => row.query),
      impressions: rangeImpressions,
      clicks,
      // Deliberately conservative: reaching page 1 rarely means owning it.
      estimatedMonthlyClicks: Math.round(rangeImpressions * expectedCtr(3) * 0.6),
      basis:
        `Reach score uses log-scaled impressions. Proximity assumes position ${rangePosition.toFixed(1)} ` +
        "of a 5-20 band. Upside assumes partial capture of a top-3 position, which is deliberately " +
        "conservative — reaching page 1 rarely means owning it.",
    });
  }

  return opportunities;
}

/**
 * Cannibalisation: multiple pages from the same site competing for one query.
 *
 * Google splits signals and confidence across them. No amount of on-page
 * tweaking fixes this: it requires deciding which page wins and pointing the
 * others at it.
 */
export function findCannibalisation(rows: QueryPerformance[]): Opportunity[] {
  const competition = new Map<string, Map<string, QueryPerformance>>();

  for (const row of rows) {
    if (row.impressions < 10) continue;

    const pages = competition.get(row.query) ?? new Map<string, QueryPerformance>();
    const existing = pages.get(row.page);
    // Keep the strongest version of a page+query pair.
    if (!existing || row.impressions > existing.impressions) {
      pages.set(row.page, row);
    }
    competition.set(row.query, pages);
  }

  const opportunities: Opportunity[] = [];

  for (const [query, pages] of competition) {
    if (pages.size < 2) continue;

    const ranked = [...pages.entries()].sort((a, b) => a[1].position - b[1].position);
    const leader = ranked[0];
    if (!leader) continue;
    const [winner, winnerRow] = leader;
    const losers = ranked.slice(1);

    const totalImpressions = ranked.reduce((sum, [, row]) => sum + row.impressions, 0);
    const loserImpressions = losers.reduce((sum, [, row]) => sum + row.impressions, 0);

    // Only flag it when the split is costing something meaningful.
    if (totalImpressions < 50 || loserImpressions < 20) continue;

    opportunities.push({
      type: "CANNIBALISATION",
      score: clamp(impressionWeight(totalImpressions) * 55 + losers.length * 8),
      title: `Multiple pages compete for "${query}"`,
      rationale:
        `${pages.size} pages from this site appear for this single query, averaging position ` +
        `${winnerRow.position.toFixed(1)} at best. Google is dividing relevance signals across them, ` +
        "so none ranks as high as one consolidated page should.",
      action:
        `Pick the strongest page (${new URL(winner).pathname}), merge in whatever the others cover ` +
        "uniquely, then 301 the remaining pages to it. Do not delete them — you will lose the " +
        "signals they already carry.",
      pages: ranked.map(([page]) => page),
      queries: [query],
      impressions: totalImpressions,
      clicks: winnerRow.clicks,
      estimatedMonthlyClicks: Math.round(loserImpressions * expectedCtr(winnerRow.position) * 0.5),
      basis:
        `Split across ${pages.size} pages. ${losers.length} non-winning page(s) hold ` +
        `${loserImpressions.toLocaleString()} impressions that would otherwise concentrate on the ` +
        "primary page.",
    });
  }

  return opportunities;
}

/**
 * Zero-click with high impressions: a snippet or AI answer is intercepting.
 *
 * The newest and least-served pattern. When a query earns impressions but
 * essentially no clicks, Google is usually answering it inline — a featured
 * snippet, People Also Ask, or an AI Overview. Optimising for the snippet block
 * is a different job from optimising for the blue link.
 */
export function findZeroClick(rows: QueryPerformance[]): Opportunity[] {
  const opportunities: Opportunity[] = [];

  for (const [page, pageRows] of byPage(rows)) {
    const { clicks, impressions } = pageTotals(pageRows);
    if (impressions < 100 || clicks > impressions * 0.02) continue;

    // ZERO_CLICK must not compete with CTR_DEFICIT for the same evidence. A
    // page at position 2 with 42 clicks is an under-converting title, not a
    // snippet interception — it is already ranked well, so the fix is the
    // title, not the page structure. Only report interception for pages that
    // are NOT already performing well on position, otherwise every weak CTR
    // gets diagnosed twice with two different, contradictory prescriptions.
    const ctrDeficitDetected = (() => {
      const position = weightedPosition(pageRows);
      if (position > 5) return false;
      const actualCtr = clicks / impressions;
      const expected = expectedCtr(position);
      return expected - actualCtr > 0.02 && actualCtr < expected * 0.7;
    })();
    if (ctrDeficitDetected) continue;

    // No upper position cut-off here. AI Overviews and featured snippets
    // intercept queries precisely when we rank well — position 1-5 is where
    // zero-click happens. A page deep in the results losing clicks is normal
    // and not an interception problem.
    const position = weightedPosition(pageRows);
    if (position > 10) continue;
    // Evidence list: the highest-impression queries are what a human needs to
    // reproduce the search and see what is intercepting it. Listed rather than
    // used as a gate — a page can be near-zero-click while no single query
    // drops below 2 clicks.
    const evidence = [...pageRows]
      .sort((a, b) => b.impressions - a.impressions)
      .slice(0, 5);

    opportunities.push({
      type: "ZERO_CLICK",
      score: clamp(impressionWeight(impressions) * 65),
      title: "High impressions, almost no clicks",
      rationale:
        `This page is shown ${impressions.toLocaleString()} times a month at average position ` +
        `${position.toFixed(1)} yet converts on just ${clicks} of them. That pattern usually means ` +
        "Google is answering the query directly on the results page, so the click never arrives.",
      action:
        "Check what Google shows above the results for these queries in an incognito window. If a " +
        "featured snippet or AI Overview holds it, restructure the page to answer that exact question " +
        "in the first 100 words, in a format Google can quote.",
      pages: [page],
      queries: evidence.map((row) => row.query),
      impressions,
      clicks,
      // We do not model upside here rather than invent it.
      estimatedMonthlyClicks: 0,
      basis:
        "Zero-click pages cannot be modelled from position data alone, so no upside is estimated. " +
        "Verify the interception manually first; the fix depends entirely on what is actually " +
        "occupying the space above the fold.",
    });
  }

  return opportunities;
}

/**
 * Run every detector and return one ranked list.
 *
 * The point of scoring across types is that a client should not have to decide
 * whether a title rewrite or a content expansion is more urgent. The ordering
 * is the deliverable.
 */
export function findOpportunities(rows: QueryPerformance[]): Opportunity[] {
  const validated = rows.map((row) => QueryPerformanceSchema.parse(row));

  const all = [
    ...findCtrDeficits(validated),
    ...findStrikingDistance(validated),
    ...findCannibalisation(validated),
    ...findZeroClick(validated),
  ];

  // One page, one recommendation. A URL can satisfy several detectors, and a
  // client told "rewrite the title" and "restructure for snippets" for the same
  // page gets contradictory instructions and stops trusting the report. Keep
  // the higher-scoring finding.
  const byPage = new Map<string, Opportunity>();
  for (const opportunity of all) {
    // Cannibalisation spans pages, so it is keyed separately and never merged.
    if (opportunity.type === "CANNIBALISATION") continue;

    const key = opportunity.pages[0];
    if (key === undefined) continue;

    const existing = byPage.get(key);
    if (!existing || opportunity.score > existing.score) {
      byPage.set(key, opportunity);
    }
  }

  const cannibalisation = all.filter(
    (opportunity) => opportunity.type === "CANNIBALISATION",
  );

  const merged = [...byPage.values(), ...cannibalisation];

  return merged.sort((a, b) => b.score - a.score || b.impressions - a.impressions);
}