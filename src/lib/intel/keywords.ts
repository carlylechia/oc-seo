/**
 * Keyword candidates, ranked.
 *
 * ## What this is and is not
 *
 * This is a *keyword opportunity* engine, not a search-volume product. There is
 * no volume database here and there never will be one: Google has never exposed
 * a keyword volume API that does not sit behind an active Ads account, and the
 * paid providers that do have it are charging $50+/month for the privilege.
 *
 * So unlike the backlink question — where the answer is a flat no because the
 * data only exists inside Google's ranking systems — this works entirely from
 * data we already hold:
 *
 * - **Tier 1** reads the crawl to learn what the site is *about*. Titles,
 *   headings, meta descriptions and JSON-LD are already extracted and stored.
 * - **Tier 2** mines the site's own Search Console queries. That is first-party
 *   data: real queries, real positions, real impressions, belonging to this
 *   specific site. It is higher quality than anything a third-party database
 *   can offer, because it is measured rather than modelled.
 *
 * What we cannot produce is absolute monthly volume. Every figure below is
 * either *observed* (Search Console) or *derived from observation* (the
 * arithmetic in `basis`). Nothing is estimated from a model, and every candidate
 * carries where it came from so a reader can check it.
 *
 * The ranking principle is the same one the rest of the product uses: rank by
 * value recovered per hour of work, not by raw size. A keyword you rank 3rd for
 * with no clicks is worth more than one with ten times the impressions at
 * position 40.
 */

import { z } from "zod";
import { expectedCtr } from "./expected-ctr";

/* -------------------------------------------------------------------------- */
/* Inputs                                                                      */
/* -------------------------------------------------------------------------- */

/**
 * What we know about a page from the crawl. A projection of the `Page` model,
 * not the model itself, so this stays a pure function and testable without a
 * database.
 */
export const PageTopicSchema = z.object({
  url: z.string().url(),
  title: z.string().nullable(),
  metaDescription: z.string().nullable(),
  /** Heading text, in document order. h1 first when present. */
  headings: z.array(z.string()).default([]),
  /** @type values from JSON-LD, e.g. "Service", "FAQPage", "Article". */
  structuredTypes: z.array(z.string()).default([]),
  wordCount: z.number().int().nonnegative().default(0),
});
export type PageTopic = z.infer<typeof PageTopicSchema>;

/** One row of stored Search Console performance, already validated. */
export const KeywordRowSchema = z.object({
  page: z.string().url(),
  query: z.string().min(1),
  position: z.number().positive(),
  clicks: z.number().int().nonnegative(),
  impressions: z.number().int().nonnegative(),
});
export type KeywordRow = z.infer<typeof KeywordRowSchema>;

/* -------------------------------------------------------------------------- */
/* Output                                                                      */
/* -------------------------------------------------------------------------- */

/**
 * Where a candidate came from. This is the audit trail.
 *
 * `GSC` means we have seen it rank. `CRAWL` means we inferred it from what the
 * site says about itself, and it may never have been searched for — so it is
 * reported as a hypothesis, not a finding. A tool that cannot tell those apart
 * is a tool that gets a client to write six months of content for nothing.
 */
export const KeywordSourceSchema = z.enum([
  /** Observed in our own Search Console data. */
  "GSC",
  /** Derived from crawled titles, headings and structured data. */
  "CRAWL",
]);
export type KeywordSource = z.infer<typeof KeywordSourceSchema>;

/**
 * What should be done about a keyword.
 *
 * `HELD_QUERY` is the interesting one: a query the site gets impressions for
 * but no clicks. Unlike a volume-less keyword, its value is *already measured*
 * in impressions sitting on the table.
 */
export const KeywordActionSchema = z.enum([
  /** Ranking on page 1, under-clicking. Rewrite the snippet. */
  "HELD_QUERY",
  /** Close enough to page 1 that a small push gets there. */
  "PUSH_TO_PAGE_1",
  /** Ranks but earns nothing. Usually a snippet or AI answer above the fold. */
  "WIN_CLICKS_BACK",
  /** Not ranking. Either build the page, or leave it. */
  "NEW_CONTENT",
  /** Ranks well and clicks well. Leave it alone. */
  "HOLD",
]);
export type KeywordAction = z.infer<typeof KeywordActionSchema>;

export const KeywordOpportunitySchema = z.object({
  phrase: z.string().min(1),
  /** 0-100. Comparable across actions, so the list is one ranked thing. */
  score: z.number().min(0).max(100),
  action: KeywordActionSchema,
  source: KeywordSourceSchema,
  /** Why this is on the list, and what it rests on. */
  rationale: z.string(),
  /** The concrete change. Never "improve SEO for this keyword". */
  action_: z.string(),
  /** Pages we would change. Empty for NEW_CONTENT when nothing fits. */
  pages: z.array(z.string().url()),
  impressions: z.number().int().nonnegative().default(0),
  clicks: z.number().int().nonnegative().default(0),
  /** Best observed position, or null when we have never ranked. */
  position: z.number().nullable().default(null),
  /** Clicks per month recoverable. Null when we cannot estimate it. */
  estimatedMonthlyClicks: z.number().nullable().default(null),
  /** The arithmetic, in words. Never a black box. */
  basis: z.string(),
});

export type KeywordOpportunity = z.infer<typeof KeywordOpportunitySchema>;

/* -------------------------------------------------------------------------- */
/* Tunables                                                                    */
/* -------------------------------------------------------------------------- */

/** Below this, impressions are noise rather than evidence. */
export const MIN_KEYWORD_IMPRESSIONS = 10;

/**
 * Words that describe the medium rather than the subject.
 *
 * Kept as a denylist rather than relying on a length filter: "how" and "best"
 * are genuinely useful in a keyword ("best dental implants") and genuinely
 * useless as a topic signal ("about us"). Only the navigation and legal
 * vocabulary goes, which is reliable.
 */
const STOP_PHRASES = new Set([
  "home", "about", "about us", "contact", "contact us", "privacy", "terms",
  "terms and conditions", "cookies", "cookie policy", "sitemap", "faq",
  "faqs", "search", "login", "log in", "sign in", "sign up", "register",
  "account", "cart", "checkout", "blog", "news", "events", "gallery",
  "portfolio", "team", "careers", "jobs", "press", "media", "links",
  "sitemap xml", "skip to content", "read more", "learn more", "click here",
  "menu", "toggle navigation", "back to top", "404", "page not found",
]);

/**
 * Inflection tails stripped when reducing a heading to a topic.
 *
 * Not a stemmer — an actual Porter stemmer mangles product phrases
 * ("dentistry" -> "dentist" is fine, but "implants" -> "implant" next to
 * "implantation" merges two different intents). This only removes endings that
 * do not change what a searcher is asking for.
 */
const TAIL_SUFFIXES = [
  "services", "service", "solutions", "solution", "products", "product",
  "company", "companies", "business", "businesses", "consulting",
  "consultancy", "consultants", "specialists", "specialist", "experts",
  "expert", "guides", "guide", "articles", "article", "posts", "post",
  "news", "updates", "update", "insights", "insight", "tips", "tip",
];

const GENERIC_HEAD_WORDS = new Set([
  "the", "a", "an", "and", "or", "of", "for", "to", "in", "on", "with",
  "our", "we", "you", "your", "is", "are", "was", "were", "be", "by",
  "at", "from", "that", "this", "it", "as",
]);

/**
 * Words that disqualify a phrase outright wherever they appear.
 *
 * Separate from `STOP_PHRASES`, which matches whole phrases: "privacy" alone is
 * not a topic, but neither is "privacy policy" or "our privacy policy". Matching
 * the phrase exactly let "privacy policy" through as a keyword, which is worse
 * than missing it — a client seeing "privacy policy" in a keyword list concludes
 * the tool is broken.
 *
 * Each of these is legal or navigational vocabulary that never appears inside a
 * commercial topic phrase.
 */
const DISQUALIFYING_TOKENS = new Set([
  "privacy", "cookies", "cookie", "terms", "gdpr", "disclaimer", "sitemap",
  "login", "logout", "signin", "signout", "signup", "register", "unsubscribe",
  "careers", "jobs", "copyright", "trademark", "refund", "returns",
]);

/**
 * Separators that divide a title into topic and brand.
 *
 * "Dental Implants in Manchester | Example Clinic" is the overwhelmingly
 * common shape, and without this the whole string including the company name
 * becomes one long phrase nobody searches for. The first segment is the
 * descriptive part, so it is the one worth keeping.
 */
const TITLE_SEPARATORS = /\s*[|·•–—:]\s*/;

/* -------------------------------------------------------------------------- */
/* Tier 1 — what is the site about?                                            */
/* -------------------------------------------------------------------------- */

/** Strip a trailing nav/plural tail so "Dental implants" and "Implants" match. */
function normalisePhrase(phrase: string): string {
  let cleaned = phrase
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    // Apostrophes inside words: "chiropractor's" -> "chiropractors"
    .replace(/['’]s\b/g, "s")
    .replace(/[^a-z0-9\s'-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  for (const suffix of TAIL_SUFFIXES) {
    if (cleaned.endsWith(` ${suffix}`)) {
      cleaned = cleaned.slice(0, -(suffix.length + 1)).trim();
    }
  }

  return cleaned;
}

function isUsableTopic(phrase: string): boolean {
  if (phrase.length < 3) return false;
  if (STOP_PHRASES.has(phrase)) return false;
  if (GENERIC_HEAD_WORDS.has(phrase)) return false;
  // A single common word is a topic about the whole business, not a keyword.
  if (!phrase.includes(" ")) return false;
  // Rejects legal and account vocabulary wherever it appears in the phrase.
  for (const token of phrase.split(" ")) {
    if (DISQUALIFYING_TOKENS.has(token)) return false;
  }
  return true;
}

/**
 * Drop filler words wherever they appear, so "Dental implants in Manchester"
 * becomes "dental implants manchester".
 *
 * Only words with no topic content are removed, and only when at least two real
 * words survive. "Cost of living" becomes "cost living" rather than "cost" or
 * "living" — collapsing to a single word would destroy the phrase, which is why
 * `isUsableTopic` rejects single-word topics outright.
 */
function trimFiller(phrase: string): string {
  const kept = phrase
    .split(" ")
    .filter((word) => word.length > 0 && !GENERIC_HEAD_WORDS.has(word));
  return kept.join(" ");
}

/**
 * Count how many distinct pages assert a phrase, so a site-wide phrase
 * ("web design") does not outrank a page's actual subject just by appearing in
 * every footer link.
 */
function extractTopics(pages: PageTopic[]): Map<string, { pages: Set<string>; weight: number }> {
  const topics = new Map<string, { pages: Set<string>; weight: number }>();

  const add = (raw: string, weight: number, pageUrl: string) => {
    const phrase = trimFiller(normalisePhrase(raw));
    if (!isUsableTopic(phrase)) return;

    const existing = topics.get(phrase);
    if (existing) {
      existing.pages.add(pageUrl);
      // Repeat assertion on the same page is weak evidence; take the max.
      existing.weight = Math.max(existing.weight, weight);
    } else {
      topics.set(phrase, { pages: new Set([pageUrl]), weight });
    }
  };

  for (const page of pages) {
    // Title is the strongest single assertion a page makes about itself. It is
    // also usually "Topic | Brand", so take the first segment — the brand half
    // is never a keyword.
    if (page.title) {
      const [topic] = page.title.split(TITLE_SEPARATORS);
      if (topic) add(topic, 1.0, page.url);
    }

    // h1/h2 outrank h4; structured types add intent the wording may lack.
    page.headings.forEach((heading, index) => {
      const level = Math.min(3, Math.floor(index / 2) + 1);
      add(heading, 0.9 - (level - 1) * 0.15, page.url);
    });

    // A Service or Product schema type means this page is *about* that thing,
    // which a heading phrased loosely may not say.
    for (const type of page.structuredTypes) {
      const cleaned = normalisePhrase(type);
      if (cleaned.length > 3 && !GENERIC_HEAD_WORDS.has(cleaned)) {
        add(cleaned, 0.7, page.url);
      }
    }
  }

  return topics;
}

/* -------------------------------------------------------------------------- */
/* Tier 2 — what does Google already show us?                                  */
/* -------------------------------------------------------------------------- */

/**
 * Collapse stored rows to one entry per query.
 *
 * Rows arrive per page+query per sync window, so the same query appears many
 * times. Summing clicks and impressions across pages is right for totals, but
 * position has to be impression-weighted or a query ranking 3rd on one page and
 * 60th on another averages to a flattering lie.
 */
function collapseQueries(rows: KeywordRow[]): Map<
  string,
  { impressions: number; clicks: number; position: number; pages: Set<string> }
> {
  const byQuery = new Map<
    string,
    { impressions: number; clicks: number; weightedPosition: number; pages: Set<string> }
  >();

  for (const row of rows) {
    const key = normalisePhrase(row.query);
    const existing = byQuery.get(key) ?? {
      impressions: 0,
      clicks: 0,
      weightedPosition: 0,
      pages: new Set<string>(),
    };
    existing.impressions += row.impressions;
    existing.clicks += row.clicks;
    existing.weightedPosition += row.position * row.impressions;
    existing.pages.add(row.page);
    byQuery.set(key, existing);
  }

  const collapsed = new Map<
    string,
    { impressions: number; clicks: number; position: number; pages: Set<string> }
  >();
  for (const [key, value] of byQuery) {
    collapsed.set(key, {
      impressions: value.impressions,
      clicks: value.clicks,
      position: value.impressions > 0 ? value.weightedPosition / value.impressions : 0,
      pages: value.pages,
    });
  }
  return collapsed;
}

/* -------------------------------------------------------------------------- */
/* Scoring                                                                     */
/* -------------------------------------------------------------------------- */

function clamp(value: number, min = 0, max = 100): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Log-scaled impressions weight, same shape as the opportunity detectors.
 *
 * Impressions span orders of magnitude and the score must not collapse into
 * "your three biggest pages and nothing else".
 */
function impressionWeight(impressions: number): number {
  if (impressions <= 0) return 0;
  return Math.log10(impressions + 10) / Math.log10(1100);
}

/**
 * How much traffic a query is currently leaving on the table.
 *
 * This is the whole product thesis in one function: clicks it *should* earn at
 * its current position, minus the clicks it earns. A query at position 3 with
 * zero clicks is a snippet problem worth fixing this afternoon.
 */
function recoverableClicks(
  position: number,
  clicks: number,
  impressions: number,
): { potential: number; uplift: number; expected: number } {
  const expected = expectedCtr(position);
  const potential = Math.round(impressions * expected);
  return { potential, uplift: Math.max(0, potential - clicks), expected };
}

/**
 * Is the shortfall worth telling someone about?
 *
 * `uplift > 0` alone is far too loose a test. Expected CTR is interpolated
 * between published figures, and rounding a position of 4.0 means the true
 * expected value sits somewhere either side of it — so a query earning 99% of
 * what its position should yield still shows a positive uplift of one or two
 * clicks. Without this guard the list fills up with "earn 1 more click", which
 * is how a tool ends up selling work nobody needs.
 *
 * Mirrors the relative test in the CTR-deficit detector: the actual CTR must be
 * materially below expected, not merely a hair under it.
 */
function isMaterialShortfall(position: number, clicks: number, impressions: number): boolean {
  if (impressions <= 0) return false;
  const expected = expectedCtr(position);
  if (expected <= 0) return false;

  // Relative test only, deliberately.
  //
  // An absolute floor ("at least 2 percentage points short") is the right shape
  // for the CTR-deficit detector, which only runs in the top 5 where expected
  // CTR is 6%+ and 2 points is a third of the expectation. It is wrong here:
  // keywords are assessed out to position 20, where expected CTR is about 0.5%,
  // and a 2-point floor makes the test unsatisfiable — everything reads as
  // healthy. A query at position 11 earning 0.2% against an expected 1.4% is
  // an 85% shortfall and must not be filed as "nothing to do here".
  const actualCtr = clicks / impressions;
  return actualCtr < expected * 0.7;
}

/* -------------------------------------------------------------------------- */
/* The engine                                                                  */
/* -------------------------------------------------------------------------- */

export interface KeywordInput {
  pages: PageTopic[];
  rows: KeywordRow[];
}

/**
 * Rank keyword opportunities.
 *
 * Tier 2 candidates are evidence; tier 1 candidates are hypotheses. Both are
 * returned, distinguished by `source`, so the UI can show a crawl-derived
 * suggestion with visibly less confidence than a measured query.
 *
 * Tier 1 candidates only surface when the site has no Search Console data for
 * them at all. Once a phrase appears in Search Console, the measured version
 * replaces the inferred one — we would be guessing about something we can
 * measure.
 */
export function findKeywordOpportunities(input: KeywordInput): KeywordOpportunity[] {
  const { pages, rows } = input;

  const validatedRows = rows.map((row) => KeywordRowSchema.parse(row));
  const observed = collapseQueries(validatedRows);
  const topics = extractTopics(pages);

  const opportunities: KeywordOpportunity[] = [];

  // ---- Tier 2: observed queries -------------------------------------------
  for (const [phrase, data] of observed) {
    if (data.impressions < MIN_KEYWORD_IMPRESSIONS) continue;
    // A one-word query is usually a brand name. We cannot rank for or against
    // our own brand in a way that means anything here.
    if (!phrase.includes(" ")) continue;

    const { uplift, expected } = recoverableClicks(data.position, data.clicks, data.impressions);
    const positionList = [...data.pages];

    let action: KeywordAction;
    let score: number;
    let rationale: string;
    let nextAction: string;

    // Action is decided by position first, because that determines what kind of
    // work fixes it. Ranking at position 11 is not a snippet problem whatever
    // its CTR, and telling someone to restructure for featured snippets when the
    // page is on page two is advice that cannot work.
    if (data.position <= 5 && data.clicks === 0) {
      action = "HELD_QUERY";
      score = clamp(
        45 + impressionWeight(data.impressions) * 25 + Math.min(15, data.position * 3),
      );
      rationale =
        "Ranks in the top 5 and gets no clicks. Google has already decided this page is relevant, " +
        "so the loss is in the title and description, not in authority or content.";
      nextAction =
        "Rewrite the title and meta description to earn the click. No new content and no link building needed.";
    } else if (data.position > 5 && data.position <= 20) {
      // Striking distance, clicks or not. A query earning one click at position 11
      // is still a page-one question, so it must not be filed as a CTR problem.
      action = "PUSH_TO_PAGE_1";
      score = clamp(
        30 + impressionWeight(data.impressions) * 35 + (20 - data.position) * 1.2,
      );
      rationale =
        "Ranks between positions 6 and 20 with real impressions. Close enough that a targeted " +
        "improvement gets it onto page one, where the click-through rate is several times higher.";
      nextAction =
        "Strengthen the part of the page that matches this query, and check nothing else on the page is competing with it.";
    } else if (data.position <= 5 && isMaterialShortfall(data.position, data.clicks, data.impressions)) {
      action = "WIN_CLICKS_BACK";
      score = clamp(20 + impressionWeight(data.impressions) * 20 + Math.min(20, uplift));
      rationale =
        `Earns some clicks but far fewer than its position should produce. A featured snippet or an ` +
        `AI answer is likely intercepting above the fold.`;
      nextAction =
        "Answer the query directly and early in the page, in a form a snippet can lift.";
    } else {
      action = "HOLD";
      // Ranking well and clicking well needs no work, so it must not crowd the
      // list. Present but scored low.
      score = clamp(10 + impressionWeight(data.impressions) * 15);
      rationale = "Ranks well and earns its clicks. Nothing to fix here.";
      nextAction = "No action. Do not touch this page for this query.";
    }

    opportunities.push({
      phrase,
      score,
      action,
      source: "GSC",
      rationale,
      action_: nextAction,
      pages: positionList,
      impressions: data.impressions,
      clicks: data.clicks,
      position: Number(data.position.toFixed(1)),
      estimatedMonthlyClicks: uplift,
      basis:
        `${data.impressions.toLocaleString("en-GB")} impressions at average position ` +
        `${data.position.toFixed(1)} → expected CTR about ${(expected * 100).toFixed(1)}%, ` +
        `so roughly ${Math.round(data.impressions * expected).toLocaleString("en-GB")} clicks. ` +
        `Earning ${data.clicks.toLocaleString("en-GB")}. Gap: ${uplift.toLocaleString("en-GB")}/month.`,
    });
  }

  // ---- Tier 1: topics asserted by the crawl --------------------------------
  for (const [phrase, data] of topics) {
    // Already measured. The observed entry above is strictly better evidence.
    if (observed.has(phrase)) continue;

    const pageCount = data.pages.size;
    const pageList = [...data.pages];

    // A phrase asserted by one page, on that page's own subject, is the
    // strongest crawl-derived signal there is. Asserted by ten pages it is
    // probably site furniture.
    const specificity = pageCount === 1 ? 1 : 1 / Math.sqrt(pageCount);

    opportunities.push({
      phrase,
      score: clamp(18 + data.weight * 14 + specificity * 12),
      action: "NEW_CONTENT",
      source: "CRAWL",
      rationale:
        `Your site says it offers this — it appears in the ${pageCount === 1 ? "title or headings of one page" : `headings of ${pageCount} pages`}. ` +
        "It does not appear in your Search Console data, so either nobody searches for it or " +
        "the page is not ranking. This is a hypothesis, not a measured opportunity.",
      action_:
        "Decide whether this is worth a dedicated page. If the page already exists, strengthen " +
        "it around this phrase; if not, this is a content decision, not an optimisation.",
      pages: pageList,
      impressions: 0,
      clicks: 0,
      position: null,
      // Null, not zero. We genuinely do not know, and a zero here would read as
      // "worthless" rather than "unknown".
      estimatedMonthlyClicks: null,
      basis:
        `Derived from crawl: appears in the title or headings of ${pageCount} page(s). ` +
        `No Search Console impressions recorded for this phrase, so no traffic can be estimated.`,
    });
  }

  opportunities.sort((a, b) => b.score - a.score || b.impressions - a.impressions);
  return opportunities;
}

/* -------------------------------------------------------------------------- */
/* Content-gap analysis                                                        */
/* -------------------------------------------------------------------------- */

/**
 * Does a query look like something this page could credibly satisfy?
 *
 * Pure token overlap between the query and the page's own language, so it
 * decides nothing an auditor would disagree with. This is deliberately
 * conservative: the AI layer does the editorial judgement in the strategy
 * report, and this exists to keep obviously-unrelated pairs out of the gap list.
 */
export function topicalFit(query: string, page: PageTopic): number {
  const pageTokens = new Set(
    [
      page.title ?? "",
      page.metaDescription ?? "",
      ...page.headings,
      ...page.structuredTypes,
    ]
      .join(" ")
      .toLowerCase()
      .split(/[^a-z0-9']+/)
      .filter((t) => t.length > 2 && !GENERIC_HEAD_WORDS.has(t)),
  );

  if (pageTokens.size === 0) return 0;

  const queryTokens = query
    .toLowerCase()
    .split(/[^a-z0-9']+/)
    .filter((t) => t.length > 2 && !GENERIC_HEAD_WORDS.has(t));

  if (queryTokens.length === 0) return 0;

  const hits = queryTokens.filter((token) => pageTokens.has(token)).length;
  // Partial credit matters: "dental implants cost" should score well against a
  // page about dental implants even though "cost" appears nowhere on it.
  return hits / queryTokens.length;
}
