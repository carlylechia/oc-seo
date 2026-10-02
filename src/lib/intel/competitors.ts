/**
 * Competitor comparison.
 *
 * ## What this is honestly able to say
 *
 * Both sides are crawled by the same code and scored by the same rules, so the
 * comparison is genuinely apples-to-apples. That is the whole reason it exists
 * and the reason it is worth building for free:
 *
 * - "They have structured data on 40 of 60 pages. You have it on 2."
 * - "They cover four subjects you have no page for."
 * - "Their crawl found 12 broken internal links. Yours found 31."
 *
 * ## What it cannot say
 *
 * **It cannot say who ranks.** That is a SERP question and Google does not
 * publish SERPs; it needs paid data. Anything claiming to know from a crawl who
 * outranks whom is guessing, and a guess in a client report is worse than
 * silence. `CompetitorSerp` stores the real answer when a provider is configured.
 *
 * ## The failure mode to avoid
 *
 * A comparison that flatters the client. "You are better than your competitors"
 * is what a vendor wants to hear and is not what the data says. Every finding
 * here is symmetric: it reports gaps in both directions and does not assume which
 * side is the one being sold to.
 */

import { z } from "zod";

export const CompetitorProfileSchema = z.object({
  /** Display name, usually the hostname. */
  label: z.string().min(1),
  /** 0-100 from the same rules the client's own audit uses. */
  score: z.number().min(0).max(100),
  pagesCrawled: z.number().int().nonnegative(),
  /** Included because a crawl that failed half its pages scores nothing useful. */
  pagesFailed: z.number().int().nonnegative().default(0),
  /** Lowercased topic phrases from titles and h1/h2. */
  topics: z.array(z.string()).default([]),
  /** Rule code -> pages that fired it. */
  issueCounts: z.record(z.string(), z.number().int().nonnegative()).default({}),
});
export type CompetitorProfile = z.infer<typeof CompetitorProfileSchema>;

/**
 * One difference worth acting on.
 *
 * `advantage` names which side is ahead. It is a field rather than implied by
 * ordering because "they are better at this" and "you are better at this" both
 * have to be expressible, and a one-sided report would be the vendor talking to
 * itself.
 */
export interface Comparison {
  kind: "TOPIC_GAP" | "TECH_ADVANTAGE" | "TECH_ADVANTAGE_THEIRS";
  severity: "info" | "low" | "medium";
  headline: string;
  detail: string;
  /** Phrases or rule codes this is about. */
  subjects: string[];
}

export interface CompetitorComparison {
  competitor: string;
  /** Topics they cover that this site does not. */
  topicsTheyCover: string[];
  /** Topics this site covers that they do not. */
  topicsYouCover: string[];
  /** Rule codes where this site does worse. */
  rulesWorseThanThem: { ruleCode: string; yours: number; theirs: number }[];
  /** Rule codes where this site does better. */
  rulesBetterThanThem: { ruleCode: string; yours: number; theirs: number }[];
  comparisons: Comparison[];
  /**
   * Set when the comparison cannot be made honestly — e.g. only one page crawled
   * on either side, where a topic difference is indistinguishable from a crawl
   * difference.
   */
  caveat: string | null;
}

/** Too few pages for a topic comparison to mean anything. */
export const MIN_PAGES_FOR_TOPIC_COMPARISON = 5;

function tokenise(phrase: string): Set<string> {
  return new Set(
    phrase
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length > 2),
  );
}

/**
 * Do two words refer to the same thing despite inflection?
 *
 * A full stemmer is the wrong tool here — Porter's "mangles product phrases", and
 * "implantation" and "implants" genuinely are different commercial intents. What
 * is needed is much narrower: treating a longer word as matching a shorter one
 * that is its stem, when the shared stem is long enough that it cannot be a
 * coincidence.
 *
 * Five characters is the floor. Below that, "cat" would match "catalogue" and
 * "art" would match "article", which is worse than missing a match entirely.
 */
function stemsMatch(a: string, b: string): boolean {
  if (a === b) return true;
  const [shorter, longer] = a.length <= b.length ? [a, b] : [b, a];
  if (shorter.length < 5) return false;
  return longer.startsWith(shorter);
}

/**
 * Do two phrases mean the same subject?
 *
 * Exact matching alone would report "dental implants" and "dental implant cost"
 * as unrelated, which is the most obvious failure a topic comparison could have.
 * Partial credit handles it; full credit requires one to contain the other's
 * tokens.
 */
function phrasesMatch(a: string, b: string): boolean {
  if (a === b) return true;
  const ta = tokenise(a);
  const tb = tokenise(b);
  if (ta.size === 0 || tb.size === 0) return false;

  let shared = 0;
  // Stem-aware, so "dental implants" matches "dental implant cost". Without this
  // the single most obvious relationship between two SEO topics is reported as a
  // content gap, which is exactly the sort of error that makes a comparison
  // worthless.
  for (const token of ta) {
    for (const other of tb) {
      if (stemsMatch(token, other)) {
        shared += 1;
        break;
      }
    }
  }

  const smaller = Math.min(ta.size, tb.size);

  // Containment in either direction is a strong signal — "dental implant cost"
  // is the same subject as "dental implants", and reporting it as a gap is the
  // most obvious way this comparison could be wrong.
  //
  // The size guard matters: with one-word topics, containment fires constantly,
  // because every phrase containing "seo" would match every other.
  if (shared === smaller && smaller >= 2) {
    return true;
  }
  // Otherwise require most tokens to agree.
  return shared / smaller >= 0.8;
}

/**
 * Collapse topics that are the same subject wearing different punctuation.
 *
 * A live comparison against a SaaS landing page produced "leados — most crms
 * store data. leados learns from it." and "most crms store data." as two separate
 * topics, and reported 652 subjects for 60 pages. Exact-string dedupe cannot see
 * that those are one subject; token overlap can.
 */
/**
 * What counts as a topic.
 *
 * Two or more words, or one long word. A single short word is navigation
 * furniture — "home", "blog", "team", "about". But a single long word is often
 * exactly the subject a competitor covers and you do not: "invisalign",
 * "implantdentistry". Dropping those was a false negative on a real product gap,
 * which is the more damaging error here, so the bar for one word is eight
 * characters rather than none.
 */
function isTopicPhrase(phrase: string): boolean {
  if (phrase.length < 4) return false;
  const words = phrase.split(/\s+/);
  if (words.length >= 2) return true;
  return phrase.replace(/\s/g, "").length >= 8;
}

export function dedupeTopics(topics: string[]): string[] {
  const kept: { phrase: string; tokens: string[] }[] = [];

  // Longest first, so the fullest phrasing survives and the truncated variant is
  // recognised as the redundant one.
  const sorted = [...topics]
    .map((t) => t.trim().toLowerCase())
    .filter(isTopicPhrase)
    .sort((a, b) => b.length - a.length);

  for (const phrase of sorted) {
    const tokens = [...tokenise(phrase)];
    if (tokens.length === 0) continue;

    const redundant = kept.some((existing) => {
      const shared = tokens.filter((t) => existing.tokens.includes(t)).length;
      return shared / Math.min(tokens.length, existing.tokens.length) >= 0.8;
    });

    if (!redundant) kept.push({ phrase, tokens });
  }

  return kept.map((k) => k.phrase);
}

/**
 * Compare one competitor against the client's own crawl.
 *
 * Symmetric by construction: `topicGaps` is computed once and read in both
 * directions, so it cannot drift into favouring one side.
 */
export function compareCompetitor(
  you: CompetitorProfile,
  them: CompetitorProfile,
): CompetitorComparison {
  // Dedupe each side before comparing, so a topic repeated on 20 pages does not
  // appear as 20 separate things they cover that we do not.
  const yourTopics = [...new Set(you.topics.map((t) => t.trim().toLowerCase()))].filter(Boolean);
  const theirTopics = [...new Set(them.topics.map((t) => t.trim().toLowerCase()))].filter(Boolean);

  const theyCoverThatYouDoNot = theirTopics.filter(
    (t) => !yourTopics.some((y) => phrasesMatch(y, t)),
  );
  const youCoverThatTheyDoNot = yourTopics.filter(
    (y) => !theirTopics.some((t) => phrasesMatch(y, t)),
  );

  // ---- Technical comparison ------------------------------------------------

  const ruleCodes = [
    ...new Set([...Object.keys(you.issueCounts), ...Object.keys(them.issueCounts)]),
  ].sort();

  const rulesWorseThanThem: Comparison1 = [];
  const rulesBetterThanThem: Comparison1 = [];

  for (const ruleCode of ruleCodes) {
    const yours = you.issueCounts[ruleCode] ?? 0;
    const theirs = them.issueCounts[ruleCode] ?? 0;

    if (yours > theirs) {
      rulesWorseThanThem.push({ ruleCode, yours, theirs });
    } else if (theirs > yours) {
      rulesBetterThanThem.push({ ruleCode, yours, theirs });
    }
  }

  // Biggest gap first, relative rather than absolute: 5 against 1 matters more
  // on a 10-page site than on a 500-page one.
  const byRelativeGap = (a: Comparison1[number], b: Comparison1[number]) => {
    const ratioA = a.yours / Math.max(1, a.theirs);
    const ratioB = b.yours / Math.max(1, b.theirs);
    return ratioB - ratioA;
  };
  rulesWorseThanThem.sort(byRelativeGap);
  rulesBetterThanThem.sort(byRelativeGap);

  // ---- Comparisons ---------------------------------------------------------

  const comparisons: Comparison[] = [];

  if (theyCoverThatYouDoNot.length > 0) {
    const sample = theyCoverThatYouDoNot.slice(0, 6);
    comparisons.push({
      kind: "TOPIC_GAP",
      severity: theyCoverThatYouDoNot.length > 10 ? "medium" : "low",
      headline: `They cover ${theyCoverThatYouDoNot.length} subject${theyCoverThatYouDoNot.length === 1 ? "" : "s"} you have no page for`,
      detail: `Based on the titles and H1/H2s of the pages we crawled. No search volume is implied — this says they have written about a subject, not that anyone searches for it.`,
      subjects: sample,
    });
  }

  if (youCoverThatTheyDoNot.length > 0) {
    comparisons.push({
      kind: "TOPIC_GAP",
      severity: "info",
      headline: `You cover ${youCoverThatTheyDoNot.length} subject${youCoverThatTheyDoNot.length === 1 ? "" : "s"} they do not`,
      detail: "An advantage, if anyone is searching for them. We have no impression data for this site, so that part is unproven.",
      subjects: youCoverThatTheyDoNot.slice(0, 6),
    });
  }

  const worst = rulesWorseThanThem[0];
  if (worst) {
    comparisons.push({
      kind: "TECH_ADVANTAGE",
      severity: worst.theirs === 0 ? "medium" : "low",
      headline: `You have more ${labelFor(worst.ruleCode)} than they do`,
      detail: `Worst gap: ${worst.ruleCode} on ${worst.yours} of your pages against ${worst.theirs} of theirs.`,
      subjects: rulesWorseThanThem.slice(0, 5).map((r) => r.ruleCode),
    });
  }

  const best = rulesBetterThanThem[0];
  if (best) {
    comparisons.push({
      kind: "TECH_ADVANTAGE_THEIRS",
      severity: "info",
      headline: `They are ahead on ${labelFor(best.ruleCode)}`,
      detail: `${best.ruleCode}: ${best.theirs} of their pages against ${best.yours} of yours.`,
      subjects: rulesBetterThanThem.slice(0, 5).map((r) => r.ruleCode),
    });
  }

  // ---- Caveats -------------------------------------------------------------

  const caveats: string[] = [];
  if (you.pagesCrawled < MIN_PAGES_FOR_TOPIC_COMPARISON || them.pagesCrawled < MIN_PAGES_FOR_TOPIC_COMPARISON) {
    caveats.push(
      `Fewer than ${MIN_PAGES_FOR_TOPIC_COMPARISON} pages crawled on one or both sides, so the topic difference may just be a crawl difference.`,
    );
  }

  // The important one, and the reason this check exists. A live comparison
  // reported "435 subjects you have no page for" while comparing 25 of our
  // crawled pages against 60 of theirs — so a large part of the "gap" was simply
  // that we had not looked at the rest of the client's own site.
  //
  // Reporting that as a content gap would be the tool confidently inventing a
  // finding, which is exactly what this whole product is positioned against.
  if (you.pagesCrawled > 0 && them.pagesCrawled > 0) {
    const ratio = Math.max(you.pagesCrawled, them.pagesCrawled) /
      Math.min(you.pagesCrawled, them.pagesCrawled);
    if (ratio >= 2) {
      caveats.push(
        `We crawled ${you.pagesCrawled} of your pages and ${them.pagesCrawled} of theirs. Where one side was crawled much less deeply, some of the difference is pages we did not look at rather than pages that do not exist.`,
      );
    }
  }
  if (yourTopics.length === 0 || theirTopics.length === 0) {
    caveats.push(
      "One side has no usable titles or headings, so the topic comparison is incomplete.",
    );
  }

  return {
    competitor: them.label,
    topicsTheyCover: theyCoverThatYouDoNot.slice(0, 25),
    topicsYouCover: youCoverThatTheyDoNot.slice(0, 25),
    rulesWorseThanThem: rulesWorseThanThem.slice(0, 15),
    rulesBetterThanThem: rulesBetterThanThem.slice(0, 15),
    comparisons,
    caveat: caveats.length > 0 ? caveats.join(" ") : null,
  };
}

/** Shorthand for the rule-gap tuple. */
type Comparison1 = { ruleCode: string; yours: number; theirs: number }[];

/**
 * Turn a rule code into something readable.
 *
 * Rule codes are stable and machine-readable (`meta.title.missing`), which is
 * right for storage and wrong for a client report.
 */
export function labelFor(ruleCode: string): string {
  return ruleCode
    .replace(/\./g, " ")
    .replace(/_/g, " ")
    // Capitalise the first letter of each word. `String.replace` with a string
    // replacement has no access to a capture group's *transformed* value, so
    // `m.toUpperCase()` on the whole match uppercased the entire match —
    // "meta title" became "META title".
    .replace(/(^|\s)([a-z])/g, (_m, prefix: string, letter: string) => prefix + letter.toUpperCase());
}
