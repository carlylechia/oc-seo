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
      headings: [
          { level: 2, text: "Dental implants" },
          { level: 2, text: "What the procedure involves" },
          { level: 2, text: "Implant costs" },
        ],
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
      pages: [page({ title: "Privacy Policy", headings: [
          { level: 2, text: "Contact us" },
          { level: 2, text: "Terms and conditions" },
          { level: 2, text: "Cookie policy" },
        ] })],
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
    headings: [
      { level: 2, text: "What implants cost" },
      { level: 2, text: "The implant procedure" },
    ],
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

describe("tier 1 uses headings once they are persisted", () => {
  // Headings were extracted at crawl time and discarded until migration
  // `2_page_topics`. These pin the behaviour that motivated storing them.

  const withHeadings = findKeywordOpportunities({
    pages: [
      page({
        url: "https://example.com/service",
        title: "Example Clinic",
        headings: [
          { level: 2, text: "Dental implant procedure" },
          { level: 2, text: "How long implants last" },
        ],
      }),
    ],
    rows: [],
  });

  it("reads topics out of headings, not just the title", () => {
    // With the title alone the only phrase is the brand name, which is not a
    // topic. The headings are the whole signal here.
    expect(withHeadings.map((k) => k.phrase)).toContain("dental implant procedure");
    expect(withHeadings.map((k) => k.phrase)).toContain("how long implants last");
  });

  it("takes topics from h1 and h2 and ignores h3 and below", () => {
    // h3+ is where a template puts its persuasion. On a live crawl of
    // techiadigital.com it roughly quadrupled the topic list with fragments
    // like "wherever business today help grow there".
    const result = findKeywordOpportunities({
      pages: [
        page({
          url: "https://example.com/x",
          title: null,
          headings: [
            { level: 2, text: "Dental implants procedure" },
            { level: 3, text: "Book a dental implant" },
            { level: 4, text: "Dental implant finance" },
          ],
        }),
      ],
      rows: [],
    });

    expect(result.map((k) => k.phrase)).toEqual(["dental implants procedure"]);
  });

  it("prefers an h2 over an h1 restating the title", () => {
    const result = findKeywordOpportunities({
      pages: [
        page({
          url: "https://example.com/x",
          title: "Dental Clinic Manchester",
          headings: [
            { level: 1, text: "Dental Clinic Manchester" },
            { level: 2, text: "Emergency dental appointments" },
          ],
        }),
      ],
      rows: [],
    });

    const emergency = result.find((k) => k.phrase === "emergency dental appointments");
    // An h2 is the strongest independent statement a page makes; the h1 and the
    // title are the same claim twice.
    expect(emergency?.score).toBeGreaterThan(20);
  });

  it("down-weights a topic whose page has never earned an impression", () => {
    // Measured, not linguistic: this is the only demand signal available that is
    // free and honest. A page nobody reaches is not evidence of demand.
    const pages = [
      page({ url: "https://example.com/earning", title: null, headings: [{ level: 2, text: "dental implants finance" }] }),
      page({ url: "https://example.com/dead", title: null, headings: [{ level: 2, text: "book dental implant" }] }),
    ];

    const withDemand = findKeywordOpportunities({
      pages,
      rows: [],
      pagesWithImpressions: ["https://example.com/earning"],
    });

    const score = (phrase: string) => withDemand.find((k) => k.phrase === phrase)?.score;
    expect(score("dental implants finance")).toBeGreaterThan(score("book dental implant")!);
  });

  it("still shows an unproven topic, just ranked lower", () => {
    // Suppressing them entirely would hide real content gaps on sites that have
    // no Search Console data at all.
    const result = findKeywordOpportunities({
      pages: [page({ url: "https://example.com/dead", title: null, headings: [{ level: 2, text: "dental implants finance" }] })],
      rows: [],
      pagesWithImpressions: [],
    });

    expect(result.map((k) => k.phrase)).toContain("dental implants finance");
    expect(result[0]!.rationale).toMatch(/never earned an impression/i);
  });

  it("matches pages across trailing-slash, www and case differences", () => {
    // Search Console reports absolute URLs; the crawler stores normalised ones.
    // A naive string compare matches nothing and silently disables the signal.
    const result = findKeywordOpportunities({
      pages: [
        page({
          url: "https://example.com/service-page",
          title: null,
          headings: [{ level: 2, text: "dental implants finance" }],
        }),
      ],
      rows: [],
      pagesWithImpressions: ["https://WWW.Example.com/service-page/"],
    });

    expect(result[0]!.rationale).toMatch(/earn impressions/i);
  });

  it("rejects a heading that is really a sentence", () => {
    // Real examples from a live crawl of techiadigital.com, where page
    // templates committed whole sentences to heading tags.
    const result = findKeywordOpportunities({
      pages: [
        page({
          url: "https://example.com/x",
          title: "Digital marketing",
          headings: [
            {
              level: 2,
              text: "business online but growth still depends whatsapp personal socials",
            },
          ],
        }),
      ],
      rows: [],
    });

    // The title is a legitimate topic; the sentence must not appear.
    expect(result.map((k) => k.phrase)).not.toContain(
      "business online but growth still depends whatsapp personal socials",
    );
    expect(result.map((k) => k.phrase)).toEqual(["digital marketing"]);
  });

  it("keeps a long-but-real topic phrase", () => {
    // The length guard must not throw out a genuinely long service phrase.
    const result = findKeywordOpportunities({
      pages: [
        page({
          url: "https://example.com/x",
          title: null,
          headings: [
            { level: 2, text: "premium business management systems for small enterprises" },
          ],
        }),
      ],
      rows: [],
    });

    expect(result.map((k) => k.phrase)).toContain(
      "premium business management systems small enterprises",
    );
  });

  it("does not treat schema.org types as topics", () => {
    // They are single canonical words describing the *kind* of page. Every one
    // is rejected by the single-word rule, which is why this was removed rather
    // than kept as a fourth input that could never fire.
    const result = findKeywordOpportunities({
      pages: [
        page({
          url: "https://example.com/x",
          title: "Dental implants clinic",
          headings: [],
          structuredTypes: ["medicalprocedure", "faqpage", "service"],
        }),
      ],
      rows: [],
    });

    for (const type of ["medicalprocedure", "faqpage", "service"]) {
      expect(result.map((k) => k.phrase)).not.toContain(type);
    }
  });

  it("copes with a page that has no headings, as older crawls do", () => {
    const result = findKeywordOpportunities({
      pages: [page({ url: "https://example.com/x", title: "Dental implants in Manchester", headings: [] })],
      rows: [],
    });

    expect(result.map((k) => k.phrase)).toContain("dental implants manchester");
  });
});

describe("tier 3 — autocomplete suggestions", () => {
  const base = {
    pages: [page({ url: "https://example.com/x", title: "Dental implants clinic" })],
    rows: [],
  };

  it("surfaces a suggestion as its own source", () => {
    const result = findKeywordOpportunities({
      ...base,
      suggested: [{ phrase: "dental implants manchester", seed: "dental implants clinic" }],
    });

    const entry = result.find((k) => k.source === "SUGGEST");
    expect(entry?.phrase).toBe("dental implants manchester");
  });

  it("scores below every inferred topic and well below anything measured", () => {
    const result = findKeywordOpportunities({
      ...base,
      suggested: [{ phrase: "dental implants cost uk", seed: "dental implants clinic" }],
    });

    const suggested = result.find((k) => k.source === "SUGGEST")!;
    const crawl = result.find((k) => k.source === "CRAWL")!;

    // A string a search box offered is weaker evidence than a phrase the site
    // asserts about itself.
    expect(suggested.score).toBeLessThan(crawl.score);
    expect(suggested.score).toBeLessThan(30);
  });

  it("never restates something already measured", () => {
    const result = findKeywordOpportunities({
      ...base,
      rows: [row({ query: "dental implants manchester", position: 3, clicks: 1, impressions: 200 })],
      suggested: [{ phrase: "dental implants manchester", seed: "dental implants clinic" }],
    });

    expect(result.filter((k) => k.phrase === "dental implants manchester")).toHaveLength(1);
    expect(result.find((k) => k.phrase === "dental implants manchester")?.source).toBe("GSC");
  });

  it("claims no numbers, and says what a suggestion actually is", () => {
    const result = findKeywordOpportunities({
      ...base,
      suggested: [{ phrase: "dental implants price list", seed: "dental implants clinic" }],
    });

    const entry = result.find((k) => k.source === "SUGGEST")!;
    expect(entry.impressions).toBe(0);
    expect(entry.position).toBeNull();
    expect(entry.estimatedMonthlyClicks).toBeNull();
    expect(entry.rationale).toMatch(/suggestion, not a measurement/i);
  });

  it("records the seed, because the claim is only meaningful with it", () => {
    const result = findKeywordOpportunities({
      ...base,
      suggested: [{ phrase: "dental implants finance", seed: "dental implants clinic" }],
    });

    const entry = result.find((k) => k.source === "SUGGEST")!;
    expect(entry.basis).toContain("dental implants clinic");
  });

  it("is optional and adds nothing when absent", () => {
    expect(findKeywordOpportunities(base)).toEqual(
      findKeywordOpportunities({ ...base, suggested: [] }),
    );
  });
});

describe("empty input", () => {
  it("returns an empty list rather than throwing", () => {
    expect(findKeywordOpportunities({ pages: [], rows: [] })).toEqual([]);
  });
});
