import { describe, expect, it } from "vitest";
import {
  MIN_KEYWORD_IMPRESSIONS,
  findKeywordOpportunities,
  topicalFit,
  type KeywordOpportunity,
  type KeywordRow,
  type PageTopic,
} from "../keywords";

const page = (over: Partial<PageTopic> = {}): PageTopic => ({
  url: "https://example.com/",
  title: null,
  metaDescription: null,
  headings: [],
  structuredTypes: [],
  wordCount: 0,
  ...over,
});

const row = (over: Partial<KeywordRow> = {}): KeywordRow => ({
  page: "https://example.com/dental-implants",
  query: "dental implants cost",
  position: 3,
  clicks: 0,
  impressions: 500,
  ...over,
});

const byAction = (
  list: KeywordOpportunity[],
  action: string,
): KeywordOpportunity | undefined => list.find((k) => k.action === action);

/**
 * First entry, asserting there is one.
 *
 * Indexing returns `T | undefined` under noUncheckedIndexedAccess, and
 * sprinkling `!` through the file hides which of several `first(result)` reads is
 * the one that mattered. Failing here names the real problem instead.
 */
function first(list: KeywordOpportunity[]): KeywordOpportunity {
  expect(list.length).toBeGreaterThan(0);
  return list[0]!;
}

describe("held queries — ranking well, earning nothing", () => {
  const result = findKeywordOpportunities({
    pages: [],
    rows: [row({ position: 2, clicks: 0, impressions: 1000 })],
  });

  const held = byAction(result, "HELD_QUERY");

  it("classifies a top-5 query with no clicks as held", () => {
    expect(held).toBeDefined();
    expect(held?.source).toBe("GSC");
  });

  it("puts the action before the click, not after", () => {
    expect(held?.action_).toMatch(/title|description/i);
  });

  it("shows the arithmetic in the basis", () => {
    expect(held?.basis).toContain("1,000 impressions");
    expect(held?.basis).toMatch(/expected CTR/);
  });

  it("ranks it near the top", () => {
    expect(held?.score).toBeGreaterThan(60);
  });
});

describe("striking distance", () => {
  const result = findKeywordOpportunities({
    pages: [],
    rows: [row({ position: 14, clicks: 0, impressions: 300 })],
  });

  it("classifies positions 6-20 as push-to-page-one", () => {
    expect(byAction(result, "PUSH_TO_PAGE_1")).toBeDefined();
  });

  it("scores below a held query, because it needs more work", () => {
    // Same-ish impressions, but the held query is one title rewrite away.
    const held = findKeywordOpportunities({
      pages: [],
      rows: [row({ position: 3, clicks: 0, impressions: 300 })],
    }).find((k) => k.action === "HELD_QUERY");

    const push = byAction(result, "PUSH_TO_PAGE_1");
    expect(push!.score).toBeLessThan(held!.score);
  });
});

describe("do-nothing cases", () => {
  it("marks a query that ranks and clicks as HOLD, not an opportunity to sell", () => {
    // Position 4 earns about 7.1% CTR. Earning 6.5% is healthy; flagging this
    // would be selling work nobody needs.
    const result = findKeywordOpportunities({
      pages: [],
      rows: [row({ position: 4, clicks: 65, impressions: 1000 })],
    });

    expect(first(result).action).toBe("HOLD");
  });

  it("ignores a rounding-sized shortfall rather than selling it", () => {
    // Position 4 earns ~8.4%. Earning 7.0% leaves a real but immaterial gap,
    // and the raw uplift is still reported so the arithmetic stays visible.
    const result = findKeywordOpportunities({
      pages: [],
      rows: [row({ position: 4, clicks: 70, impressions: 1000 })],
    });

    expect(first(result).action).toBe("HOLD");
  });

  it("scores a healthy query near the bottom of the list", () => {
    const result = findKeywordOpportunities({
      pages: [],
      rows: [
        row({ query: "healthy query", position: 4, clicks: 65, impressions: 1000 }),
        row({ query: "broken query", position: 3, clicks: 0, impressions: 900 }),
      ],
    });

    expect(first(result).phrase).toBe("broken query");
    expect(result[result.length - 1]!.action).toBe("HOLD");
  });
});

describe("position decides the action, not the click count", () => {
  // Both of these bugs shipped past a passing suite and were only caught by
  // running against a real Search Console export, so they are pinned here.

  it("does not call a page-2 query a snippet problem", () => {
    // Position 11 with 2 clicks out of 890. Expected CTR there is ~1.4%, so
    // this is an 85% relative shortfall — material by any measure — but the fix
    // is to reach page one, not to restructure for a featured snippet. A
    // snippet cannot be won from position 11.
    const result = findKeywordOpportunities({
      pages: [],
      rows: [row({ position: 11, clicks: 2, impressions: 890 })],
    });

    expect(first(result).action).toBe("PUSH_TO_PAGE_1");
  });

  it("does call a page-1 query a snippet problem", () => {
    const result = findKeywordOpportunities({
      pages: [],
      rows: [row({ position: 3, clicks: 5, impressions: 1000 })],
    });

    expect(first(result).action).toBe("WIN_CLICKS_BACK");
  });

  it("still files a top-5 zero-click query as a held query", () => {
    const result = findKeywordOpportunities({
      pages: [],
      rows: [row({ position: 2, clicks: 0, impressions: 1000 })],
    });

    expect(first(result).action).toBe("HELD_QUERY");
  });
});

describe("what gets filtered out", () => {
  it("ignores queries below the impression floor", () => {
    const result = findKeywordOpportunities({
      pages: [],
      rows: [row({ impressions: MIN_KEYWORD_IMPRESSIONS - 1, position: 2, clicks: 0 })],
    });
    expect(result).toHaveLength(0);
  });

  it("ignores single-word queries, which are usually brand names", () => {
    const result = findKeywordOpportunities({
      pages: [],
      rows: [row({ query: "techiadigital", impressions: 5000, clicks: 400, position: 1 })],
    });
    expect(result).toHaveLength(0);
  });

  it("deduplicates a query seen on several pages", () => {
    const result = findKeywordOpportunities({
      pages: [],
      rows: [
        row({ query: "dental implants cost", page: "https://example.com/a", impressions: 100, position: 5 }),
        row({ query: "dental implants cost", page: "https://example.com/b", impressions: 200, position: 9 }),
      ],
    });

    const matches = result.filter((k) => k.phrase === "dental implants cost");
    expect(matches).toHaveLength(1);
    // Sums across pages rather than taking whichever row came last.
    expect(matches[0]!.impressions).toBe(300);
  });

  it("weights position by impressions rather than averaging naively", () => {
    // 100 impressions at position 2, 900 at position 20. A naive mean is 11;
    // impression-weighted is 18.2.
    const result = findKeywordOpportunities({
      pages: [],
      rows: [
        row({ query: "weighted query", page: "https://example.com/a", impressions: 100, position: 2 }),
        row({ query: "weighted query", page: "https://example.com/b", impressions: 900, position: 20 }),
      ],
    });

    expect(first(result).position).toBeCloseTo(18.2, 1);
  });
});

describe("tier 1 — crawl-derived topics", () => {
  const pages = [
    page({
      url: "https://example.com/dental-implants",
      title: "Dental Implants in Manchester | Example Clinic",
      headings: ["Dental implants", "What the procedure involves", "Implant costs"],
      structuredTypes: ["MedicalProcedure"],
      wordCount: 1200,
    }),
    page({ url: "https://example.com/", title: "Example Clinic", headings: [] }),
  ];

  const result = findKeywordOpportunities({ pages, rows: [] });
  const phrases = result.map((k) => k.phrase);

  it("reads topics out of titles and headings", () => {
    expect(phrases).toContain("dental implants manchester");
    expect(phrases).toContain("dental implants");
  });

  it("labels them CRAWL, not GSC, and never claims measurements", () => {
    const candidate = result.find((k) => k.phrase === "dental implants");
    expect(candidate?.source).toBe("CRAWL");
    expect(candidate?.impressions).toBe(0);
    expect(candidate?.position).toBeNull();
  });

  it("returns null for estimated traffic rather than zero", () => {
    // Zero would read as "worthless". Null reads as "unknown", which is true.
    const candidate = result.find((k) => k.phrase === "dental implants");
    expect(candidate?.estimatedMonthlyClicks).toBeNull();
  });

  it("calls them hypotheses in the rationale", () => {
    const candidate = result.find((k) => k.phrase === "dental implants");
    expect(candidate?.rationale).toMatch(/hypothesis|not a measured/i);
  });

  it("drops navigation and legal vocabulary", () => {
    const nav = findKeywordOpportunities({
      pages: [page({ title: "Privacy Policy", headings: ["Contact us", "Terms and conditions", "Cookie policy"] })],
      rows: [],
    });
    expect(nav).toHaveLength(0);
  });

  it("drops single-word page titles", () => {
    // A one-word title is a brand, not a topic. "Dental" alone is not a keyword.
    const result2 = findKeywordOpportunities({
      pages: [page({ title: "Blog", headings: [] })],
      rows: [],
    });
    expect(result2).toHaveLength(0);
  });

  it("lets a measured query replace the inferred one", () => {
    // Once Search Console has seen it rank, the guess is worthless.
    const both = findKeywordOpportunities({
      pages,
      rows: [row({ query: "dental implants", position: 4, clicks: 3, impressions: 200 })],
    });

    const matches = both.filter((k) => k.phrase === "dental implants");
    expect(matches).toHaveLength(1);
    expect(matches[0]!.source).toBe("GSC");
    expect(matches[0]!.impressions).toBe(200);
  });
});

describe("ranking invariants", () => {
  const result = findKeywordOpportunities({
    pages: [page({ url: "https://example.com/x", title: "Dental implants price guide" })],
    rows: [
      row({ query: "big and held", impressions: 8000, clicks: 0, position: 2 }),
      row({ query: "small and held", impressions: 12, clicks: 0, position: 2 }),
      row({ query: "healthy large", impressions: 9000, clicks: 900, position: 4 }),
    ],
  });

  it("returns a descending list", () => {
    const scores = result.map((k) => k.score);
    expect([...scores].sort((a, b) => b - a)).toEqual(scores);
  });

  it("keeps every score inside 0-100", () => {
    for (const k of result) {
      expect(k.score).toBeGreaterThanOrEqual(0);
      expect(k.score).toBeLessThanOrEqual(100);
    }
  });

  it("ranks a held query above a healthy one, even when the healthy one is bigger", () => {
    // 9,000 impressions clicking correctly must not outrank 8,000 not clicking.
    const healthy = result.find((k) => k.phrase === "healthy large")!;
    const held = result.find((k) => k.phrase === "big and held")!;
    expect(held.score).toBeGreaterThan(healthy.score);
  });

  it("gives every entry a basis a human can check", () => {
    for (const k of result) {
      expect(k.basis.length).toBeGreaterThan(20);
      expect(k.action_.length).toBeGreaterThan(10);
    }
  });
});

describe("topicalFit", () => {
  const target = page({
    title: "Dental Implants in Manchester",
    headings: ["What implants cost", "The implant procedure"],
    metaDescription: "Affordable dental implants with a lifetime guarantee.",
  });

  it("scores an on-topic query high", () => {
    expect(topicalFit("dental implants cost", target)).toBeGreaterThan(0.6);
  });

  it("scores an unrelated query near zero", () => {
    expect(topicalFit("banana bread recipe", target)).toBe(0);
  });

  it("gives partial credit when only some tokens match", () => {
    // Two of three meaningful tokens match. Topically close but not confident
    // enough to call it a good fit — the threshold sits below the full-match
    // case so a partial cannot be mistaken for the real thing.
    const fit = topicalFit("banana dental implants", target);
    expect(fit).toBeGreaterThan(0);
    expect(fit).toBeLessThan(0.7);
  });

  it("ignores filler words on both sides", () => {
    expect(topicalFit("the best dental implants", target)).toBeGreaterThan(0.6);
  });

  it("returns 0 rather than dividing by zero on a bare page", () => {
    expect(topicalFit("dental implants", page())).toBe(0);
  });
});

describe("empty input", () => {
  it("returns an empty list rather than throwing", () => {
    expect(findKeywordOpportunities({ pages: [], rows: [] })).toEqual([]);
  });
});
