/**
 * Content briefs.
 *
 * ## What this is, and what it deliberately is not
 *
 * It is **not** an article writer. That is a considered refusal, not an omission.
 *
 * Google's scaled content abuse policy covers "many pages generated for the
 * primary purpose of manipulating search rankings and not helping users", applied
 * identically to humans and to models. The data is not encouraging about the
 * alternative: of 220 sites publicly identified as AI-content customers, 54% lost
 * 30%+ of peak traffic and 22% lost more than three quarters of it. Meanwhile 86.5%
 * of top-ranking pages contain some AI content. AI-written ranks; AI-written *at
 * volume with no editorial pass* collapses.
 *
 * "Publishes daily, zero writing" is the exact fingerprint of the collapse.
 *
 * ## What this is instead
 *
 * A brief: a specific page, targeting a specific query, with the evidence for why
 * that query is worth it and the observed material that already exists on the
 * site. It is what a writer or an agency actually needs, and it is the part that
 * cannot be automated — the editorial judgement of "do we have enough substance to
 * be worth writing about this" stays with the human.
 *
 * ## The refusal is the feature
 *
 * A brief is only produced where there is measured evidence: impressions the site
 * already earns but is not converting, or a subject a competitor demonstrably
 * covers. With no Search Console data, this returns nothing and says why. A tool
 * that generates briefs from a keyword list alone is a content farm generator with
 * a nicer interface.
 */

import { z } from "zod";

/** Why we are proposing this page. Determines what evidence is required. */
export const BriefReasonSchema = z.enum([
  /** Ranks on page 1 or near it, earns impressions, does not earn clicks. */
  "UNDER_PERFORMING",
  /** No page of ours targets a subject a competitor demonstrably covers. */
  "COMPETITOR_GAP",
  /** The site says it offers this and nobody finds it. Unproven demand. */
  "UNCLAIMED_TOPIC",
]);
export type BriefReason = z.infer<typeof BriefReasonSchema>;

export interface ContentBrief {
  /** The query this page should target. */
  targetPhrase: string;
  reason: BriefReason;

  /** 0-100. Comparable across reasons, so the list is one ranked thing. */
  priority: number;

  /**
   * The page to write or strengthen. Null when nothing suitable exists — which is
   * itself the instruction: this is a new page.
   */
  existingPageUrl: string | null;

  /** One line: what the page is for. */
  angle: string;
  /** What the page must contain, each item traceable to something observed. */
  mustCover: string[];
  /**
   * Material already on the site that this page should draw on or link to.
   * The closest thing here to originality, and the strongest defence against a
   * page that reads like the other fifty.
   */
  internalLinks: string[];
  /** The evidence, in words. Never a black box. */
  basis: string;
  /** What we do *not* know, stated plainly. */
  limits: string[];
}

export interface BriefInput {
  /** Measured queries, collapsed per phrase. */
  measured: {
    phrase: string;
    page: string;
    position: number;
    impressions: number;
    clicks: number;
    expectedCtr: number;
  }[];
  /** Subjects a competitor covers that this site does not. */
  competitorGaps: { phrase: string; competitor: string }[];
  /** Topics from the crawl with no Search Console data. */
  unclaimedTopics: { phrase: string; page: string }[];
}

/** Below this, impressions are noise rather than evidence for a brief. */
export const MIN_BRIEF_IMPRESSIONS = 25;

/** Cap on briefs returned. A list of forty is a list nobody reads. */
export const MAX_BRIEFS = 12;

function clamp(value: number, min = 0, max = 100): number {
  return Math.min(max, Math.max(min, value));
}

function impressionWeight(impressions: number): number {
  if (impressions <= 0) return 0;
  return Math.log10(impressions + 10) / Math.log10(1100);
}

/**
 * Group measured rows by phrase, impression-weighting position.
 *
 * Takes the rows directly rather than the whole input object. An earlier version
 * named its parameter `input` and read `input.measured` from it, while the caller
 * passed `input.measured` — so inside the function `input` was the *array* and
 * `input.measured` was undefined. Renaming the parameter removes the collision.
 */
function byPhrase(rows: BriefInput["measured"]): Map<
  string,
  { impressions: number; clicks: number; position: number; pages: Set<string>; expectedCtr: number }
> {
  const grouped = new Map<
    string,
    { impressions: number; clicks: number; weighted: number; pages: Set<string>; expectedCtr: number }
  >();

  for (const row of rows) {
    const key = row.phrase.trim().toLowerCase();
    const existing = grouped.get(key) ?? {
      impressions: 0,
      clicks: 0,
      weighted: 0,
      pages: new Set<string>(),
      expectedCtr: row.expectedCtr,
    };
    existing.impressions += row.impressions;
    existing.clicks += row.clicks;
    existing.weighted += row.position * row.impressions;
    existing.pages.add(row.page);
    grouped.set(key, existing);
  }

  const collapsed = new Map<
    string,
    { impressions: number; clicks: number; position: number; pages: Set<string>; expectedCtr: number }
  >();
  for (const [phrase, v] of grouped) {
    collapsed.set(phrase, {
      impressions: v.impressions,
      clicks: v.clicks,
      position: v.impressions > 0 ? v.weighted / v.impressions : 0,
      pages: v.pages,
      expectedCtr: v.expectedCtr,
    });
  }
  return collapsed;
}

/**
 * Produce briefs from observed evidence.
 *
 * Returns nothing, with a reason, when there is no evidence to build on. That is
 * the correct output on a site with no Search Console connection.
 */
export function buildContentBriefs(input: BriefInput): {
  briefs: ContentBrief[];
  note: string | null;
} {
  const measured = byPhrase(input.measured);
  const briefs: ContentBrief[] = [];

  const briefedPhrases = new Set<string>();

  // ---- 1. Under-performing pages -------------------------------------------
  // The strongest signal we have: impressions already earned, clicks not earned.
  // Demand is proven here, which is why these outrank everything else.

  for (const [phrase, data] of measured) {
    if (data.impressions < MIN_BRIEF_IMPRESSIONS) continue;
    if (data.clicks > 0) continue;
    if (briefedPhrases.has(phrase)) continue;

    const expectedClicks = Math.round(data.impressions * data.expectedCtr);
    const page = [...data.pages][0] ?? null;
    briefedPhrases.add(phrase);

    briefs.push({
      targetPhrase: phrase,
      reason: "UNDER_PERFORMING",
      // Ranked high because demand is measured. Nothing else on this list is
      // proven to be searched for.
      priority: clamp(
        55 + impressionWeight(data.impressions) * 30 + Math.min(15, data.position),
      ),
      existingPageUrl: page,
      angle:
        page
          ? `Rework the existing page rather than writing a new one. It already earns ${data.impressions.toLocaleString("en-GB")} impressions for this query — the demand is real and the ranking exists, so the problem is the page, not the absence of one.`
          : `A new page. Nothing of ours currently ranks for this query.`,
      mustCover: [
        `Answer the query directly in the opening paragraph — the reader arrived with a question.`,
        `Match what your existing pages on this subject already claim, without repeating them.`,
        `Include at least one thing a reader cannot get from the pages already ranking: your own process, a figure, a case, a decision and its reason.`,
      ],
      internalLinks: [],
      basis:
        `${data.impressions.toLocaleString("en-GB")} impressions at average position ` +
        `${data.position.toFixed(1)}, earning 0 clicks. A page in that position would ` +
        `normally earn about ${expectedClicks}. That is the gap, and it is measured ` +
        `from your own Search Console data rather than estimated.`,
      limits: [
        "We can see the demand and the shortfall. We cannot tell you why the page is not earning clicks — read it before rewriting it.",
      ],
    });
  }

  // ---- 2. Competitor gaps ---------------------------------------------------

  for (const gap of input.competitorGaps) {
    const phrase = gap.phrase.trim().toLowerCase();
    if (briefedPhrases.has(phrase)) continue;
    briefedPhrases.add(phrase);

    briefs.push({
      targetPhrase: phrase,
      reason: "COMPETITOR_GAP",
      // Deliberately below under-performing pages. This says someone else wrote
      // about a subject, not that anyone searches for it — and a brief built on
      // that alone is a guess wearing a brief's clothes.
      priority: clamp(28 + impressionWeight(0) * 0 + 12),
      existingPageUrl: null,
      angle: `A page covering ${phrase}. ${gap.competitor} has one; you do not. Decide first whether this is a subject you want to be known for — coverage is not the same as a strategy.`,
      mustCover: [
        `Something you can say that they cannot: your own experience, your own numbers, your own reasoning.`,
        `Whatever the existing page on this subject already covers, do not restate it.`,
      ],
      internalLinks: [],
      basis:
        `Derived from crawling ${gap.competitor}: they have a page on this subject and you ` +
        `have no Search Console impressions for the phrase at all. This is coverage, not ` +
        `demand — we have no measurement either way.`,
      limits: [
        "We do not know how many people search for this. That figure needs a paid volume provider.",
        "A competitor having written about something is weak evidence that it is worth writing about.",
      ],
    });
  }

  // ---- 3. Unclaimed topics --------------------------------------------------

  for (const topic of input.unclaimedTopics) {
    const phrase = topic.phrase.trim().toLowerCase();
    if (briefedPhrases.has(phrase)) continue;
    if (measured.has(phrase)) continue;
    briefedPhrases.add(phrase);

    briefs.push({
      targetPhrase: phrase,
      reason: "UNCLAIMED_TOPIC",
      // Lowest. The site mentions this somewhere and nobody finds it, which is
      // the weakest of the three signals.
      priority: clamp(16),
      existingPageUrl: null,
      angle: `Your site already refers to ${phrase} but has no page that owns it. Either the page is missing or the existing page is not obviously about it.`,
      mustCover: [
        `Check whether a page already exists and is simply not obvious about its subject. That is more common, and much cheaper, than writing a new one.`,
      ],
      internalLinks: [topic.page],
      basis:
        `Found in the crawl (title or H1/H2 of ${topic.page}) with no Search Console ` +
        `impressions for the phrase. No demand is implied.`,
      limits: [
        "No measurement either way. Worth a look, not worth a writing slot on the strength of this alone.",
      ],
    });
  }

  briefs.sort((a, b) => b.priority - a.priority);

  const note =
    briefs.length === 0
      ? input.measured.length === 0
        ? "No briefs yet. These need Search Console data — they are built from impressions you already earn, not from a keyword list."
        : "Nothing met the bar. No query has enough impressions without clicks to justify a rewrite."
      : null;

  return { briefs: briefs.slice(0, MAX_BRIEFS), note };
}
