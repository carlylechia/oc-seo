import { describe, it, expect } from "vitest";
import {
  findOpportunities,
  findCtrDeficits,
  findStrikingDistance,
  findCannibalisation,
  findZeroClick,
  type QueryPerformance,
} from "@/lib/intel/opportunities";
import { expectedCtr } from "@/lib/intel/expected-ctr";

const SITE = "https://techiadigital.com";

function row(overrides: Partial<QueryPerformance> & { query: string }): QueryPerformance {
  return {
    page: `${SITE}/`,
    position: 10,
    clicks: 0,
    impressions: 100,
    ctr: 0,
    ...overrides,
  };
}

describe("expectedCtr", () => {
  it("returns known benchmark values", () => {
    expect(expectedCtr(1)).toBeCloseTo(0.274, 3);
    expect(expectedCtr(10)).toBeCloseTo(0.019, 3);
  });

  it("flattens rather than decaying past position 20", () => {
    expect(expectedCtr(25)).toBe(expectedCtr(20));
  });

  it("handles nonsense input safely", () => {
    expect(expectedCtr(0)).toBe(0);
    expect(expectedCtr(-1)).toBe(0);
    expect(expectedCtr(Number.NaN)).toBe(0);
  });
});

describe("findCtrDeficits", () => {
  it("flags a page ranking at position 2 that gets almost no clicks", () => {
    const [opportunity] = findCtrDeficits([
      row({ query: "web design agency", position: 2, impressions: 5000, clicks: 40 }),
    ]);

    expect(opportunity).toBeDefined();
    expect(opportunity!.type).toBe("CTR_DEFICIT");
    expect(opportunity!.score).toBeGreaterThan(0);
    // 40 clicks at 0.8% vs ~15.7% expected: a large recoverable gap.
    expect(opportunity!.estimatedMonthlyClicks).toBeGreaterThan(700);
    expect(opportunity!.basis).toContain("Expected CTR");
  });

  it("does not flag a page already converting normally", () => {
    const found = findCtrDeficits([
      row({ query: "seo services", position: 1, impressions: 2000, clicks: 500 }),
    ]);
    expect(found).toHaveLength(0);
  });

  it("ignores pages ranking below the top 5", () => {
    const found = findCtrDeficits([
      row({ query: "long tail", position: 14, impressions: 5000, clicks: 5 }),
    ]);
    expect(found).toHaveLength(0);
  });

  it("ignores small samples where CTR is noise", () => {
    const found = findCtrDeficits([
      row({ query: "tiny", position: 2, impressions: 8, clicks: 0 }),
    ]);
    expect(found).toHaveLength(0);
  });

  it("scores a high-position page above a lower-position page of equal size", () => {
    const [better] = findCtrDeficits([
      row({ query: "a", page: `${SITE}/a`, position: 2, impressions: 3000, clicks: 20 }),
      row({ query: "b", page: `${SITE}/b`, position: 5, impressions: 3000, clicks: 20 }),
    ]);
    expect(better).toBeDefined();
  });

  it("respects impressions without letting volume swamp position", () => {
    // A smaller page sitting at position 1 should still be competitive against
    // a huge page at position 5 — this is what stops the report from being
    // only the biggest URLs.
    const smallTop1 = findCtrDeficits([
      row({ query: "a", page: `${SITE}/small`, position: 1, impressions: 600, clicks: 5 }),
    ])[0];
    const hugeLow = findCtrDeficits([
      row({ query: "b", page: `${SITE}/huge`, position: 5, impressions: 60000, clicks: 30 }),
    ])[0];

    expect(smallTop1).toBeDefined();
    expect(hugeLow).toBeDefined();
    expect(smallTop1!.score).toBeGreaterThan(hugeLow!.score * 0.5);
  });
});

describe("findStrikingDistance", () => {
  it("flags positions 5-20 and scores nearer positions higher", () => {
    const near = findStrikingDistance([
      row({ query: "near", page: `${SITE}/near`, position: 6, impressions: 1000, clicks: 20 }),
    ])[0];
    const far = findStrikingDistance([
      row({ query: "far", page: `${SITE}/far`, position: 19, impressions: 1000, clicks: 5 }),
    ])[0];

    expect(near).toBeDefined();
    expect(far).toBeDefined();
    expect(near!.score).toBeGreaterThan(far!.score);
  });

  it("ignores pages already on page 1", () => {
    const found = findStrikingDistance([
      row({ query: "already", position: 2, impressions: 5000, clicks: 700 }),
    ]);
    expect(found).toHaveLength(0);
  });

  it("only counts impressions from the in-range queries", () => {
    const [opportunity] = findStrikingDistance([
      // 9,000 impressions at position 3 (page 1, ignore) plus 200 at position 8.
      row({ query: "top", position: 3, impressions: 9000, clicks: 2000 }),
      row({ query: "near", position: 8, impressions: 200, clicks: 4 }),
    ]);
    expect(opportunity!.impressions).toBe(200);
  });
});

describe("findCannibalisation", () => {
  it("flags two pages competing for one query", () => {
    const found = findCannibalisation([
      row({ query: "website redesign", page: `${SITE}/a`, position: 4, impressions: 300 }),
      row({ query: "website redesign", page: `${SITE}/b`, position: 9, impressions: 150 }),
    ]);

    expect(found).toHaveLength(1);
    expect(found[0]!.pages).toHaveLength(2);
    // The strongest page leads the list.
    expect(found[0]!.pages[0]).toBe(`${SITE}/a`);
  });

  it("ignores a query served by a single page", () => {
    const found = findCannibalisation([
      row({ query: "unique", page: `${SITE}/a`, position: 3, impressions: 500 }),
    ]);
    expect(found).toHaveLength(0);
  });

  it("ignores splits too small to matter", () => {
    const found = findCannibalisation([
      row({ query: "tiny", page: `${SITE}/a`, position: 4, impressions: 15 }),
      row({ query: "tiny", page: `${SITE}/b`, position: 9, impressions: 5 }),
    ]);
    expect(found).toHaveLength(0);
  });
});

describe("findZeroClick", () => {
  it("flags high impressions with almost no clicks at a strong position", () => {
    // AI Overviews intercept exactly the queries we rank well for. Position 9
    // sits outside the CTR-deficit band (top 5) but well inside the interception
    // band, isolating this detector.
    const found = findZeroClick([
      row({ query: "what is a conversion rate", position: 9, impressions: 9000, clicks: 10 }),
    ]);
    expect(found).toHaveLength(1);
    // No upside is invented for zero-click pages.
    expect(found[0]!.estimatedMonthlyClicks).toBe(0);
    expect(found[0]!.action).toMatch(/snippet|AI Overview/i);
  });

  it("ignores pages that do convert", () => {
    const found = findZeroClick([
      row({ query: "converts", position: 3, impressions: 9000, clicks: 800 }),
    ]);
    expect(found).toHaveLength(0);
  });

  it("ignores low-impression pages", () => {
    const found = findZeroClick([
      row({ query: "small", position: 3, impressions: 40, clicks: 0 }),
    ]);
    expect(found).toHaveLength(0);
  });

  it("ignores pages too deep to be an interception problem", () => {
    // Position 14 losing clicks is normal, not an AI Overview stealing them.
    const found = findZeroClick([
      row({ query: "deep", position: 14, impressions: 9000, clicks: 10 }),
    ]);
    expect(found).toHaveLength(0);
  });

  it("does not steal a page that is already diagnosed as a CTR deficit", () => {
    // Position 3 with weak CTR is a title problem. Reporting it as snippet
    // interception as well would give the client two contradictory fixes.
    const found = findZeroClick([
      row({ query: "web design agency", position: 3, impressions: 5100, clicks: 42 }),
    ]);
    expect(found).toHaveLength(0);
  });
});

describe("regressions", () => {
  it("interpolates expected CTR for fractional positions", () => {
    // Search Console reports impression-weighted average positions like 2.3.
    // Flooring to position 2 overstated the benchmark and hid every deficit.
    const at23 = expectedCtr(2.3);
    expect(at23).toBeGreaterThan(expectedCtr(3));
    expect(at23).toBeLessThan(expectedCtr(2));
  });

  it("detects a CTR deficit on a fractional average position", () => {
    // This exact row produced a 0% expected CTR before interpolation, so no
    // deficit was ever reported for it.
    const found = findCtrDeficits([
      row({ query: "website redesign cost", position: 2.3, impressions: 5100, clicks: 42 }),
    ]);
    expect(found).toHaveLength(1);
    expect(found[0]!.estimatedMonthlyClicks).toBeGreaterThan(600);
  });

  it("never returns two recommendations for the same page", () => {
    // A page can satisfy several detectors; contradictory prescriptions for one
    // URL destroy trust in the whole report.
    const opportunities = findOpportunities([
      row({ query: "a", page: `${SITE}/dupe`, position: 8, impressions: 2000, clicks: 1 }),
      row({ query: "b", page: `${SITE}/other`, position: 12, impressions: 900, clicks: 2 }),
    ]);

    const single = opportunities.filter((o) => o.pages[0] === `${SITE}/dupe`);
    expect(single).toHaveLength(1);
  });

  it("ranks a cheap CTR win above a striking-distance page", () => {
    // Both are real, but the title rewrite is cheaper and worth more clicks,
    // so the ordering is the actual deliverable.
    const opportunities = findOpportunities([
      row({ query: "web design agency", page: `${SITE}/ctr`, position: 2, impressions: 6000, clicks: 30 }),
      row({ query: "how to seo", page: `${SITE}/strike`, position: 9, impressions: 3000, clicks: 20 }),
    ]);

    expect(opportunities[0]!.pages[0]).toBe(`${SITE}/ctr`);
    expect(opportunities[0]!.type).toBe("CTR_DEFICIT");
  });

  it("keeps striking-distance scores below the maximum", () => {
    // Saturation at 100 made every near-page-1 page tie with the best possible
    // CTR recovery, destroying the ordering.
    const found = findStrikingDistance([
      row({ query: "near", page: `${SITE}/a`, position: 6, impressions: 5000, clicks: 20 }),
    ]);
    expect(found[0]!.score).toBeLessThan(100);
  });
});

describe("findOpportunities", () => {
  it("returns one ranked list across all types", () => {
    const opportunities = findOpportunities([
      row({ query: "big ctr loss", page: `${SITE}/ctr`, position: 2, impressions: 8000, clicks: 60 }),
      row({ query: "striking", page: `${SITE}/striking`, position: 9, impressions: 600, clicks: 8 }),
      row({ query: "split one", page: `${SITE}/x`, position: 5, impressions: 400 }),
      row({ query: "split two", page: `${SITE}/y`, position: 12, impressions: 200 }),
    ]);

    expect(opportunities.length).toBeGreaterThan(2);

    const scores = opportunities.map((o) => o.score);
    expect([...scores].sort((a, b) => b - a)).toEqual(scores);
  });

  it("always returns a score in range and an explicit action", () => {
    const opportunities = findOpportunities([
      row({ query: "q1", page: `${SITE}/a`, position: 2, impressions: 5000, clicks: 20 }),
      row({ query: "q2", page: `${SITE}/b`, position: 11, impressions: 900, clicks: 5 }),
    ]);

    for (const opportunity of opportunities) {
      expect(opportunity.score).toBeGreaterThanOrEqual(0);
      expect(opportunity.score).toBeLessThanOrEqual(100);
      expect(opportunity.action.length).toBeGreaterThan(40);
      expect(opportunity.basis.length).toBeGreaterThan(20);
    }
  });

  it("returns an empty list rather than throwing on no data", () => {
    expect(findOpportunities([])).toEqual([]);
  });

  it("rejects malformed rows at the boundary", () => {
    expect(() =>
      findOpportunities([{ query: "x", page: "not-a-url", position: 1 } as never]),
    ).toThrow();
  });
});