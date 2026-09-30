import { describe, it, expect } from "vitest";
import {
  normaliseReport,
  buildPrompt,
  MAX_BRIEFS,
  StrategicReportSchema,
  extractOutputText,
  type ActionBrief,
} from "@/lib/intel/report";
import type { Opportunity } from "@/lib/intel/opportunities";

const SITE = "https://techiadigital.com";

const opportunity: Opportunity = {
  type: "CTR_DEFICIT",
  score: 82,
  title: "Ranks on page 1 but is not earning clicks",
  rationale: "Position 2 on 5,000 impressions at 0.8% CTR",
  action: "Rewrite the title and meta description",
  pages: [`${SITE}/services/web-design`],
  queries: ["web design agency", "website design services"],
  impressions: 5000,
  clicks: 40,
  estimatedMonthlyClicks: 700,
  basis: "Expected CTR at position 2 is 15.7%",
};

function brief(overrides: Partial<ActionBrief> = {}): ActionBrief {
  return {
    headline: "Rewrite the title on /services/web-design",
    change: "Change the H1 and title tag to lead with the service and location.",
    impact: "Around 700 extra clicks a month at current impressions.",
    effort: "QUICK_WIN",
    urls: [`${SITE}/services/web-design`],
    confidence: 75,
    assumptions: [],
    ...overrides,
  };
}

function report(overrides: Record<string, unknown> = {}) {
  return {
    summary: "One clear win available.",
    briefs: [brief()],
    declined: [
      { recommendation: "Publish ten more blog posts", reason: "No keyword thesis yet." },
    ],
    dataGaps: ["No conversion data, so traffic value is unknown."],
    ...overrides,
  };
}

const allowed = new Set<string>(opportunity.pages);

describe("buildPrompt", () => {
  it("includes the evidence and the anti-generic constraints", () => {
    const prompt = buildPrompt([opportunity], { origin: SITE, businessContext: "Web agency" });

    expect(prompt).toContain(SITE);
    expect(prompt).toContain("Web agency");
    expect(prompt).toContain("web design agency");
    expect(prompt).toContain("declined");
    expect(prompt).toContain("Do NOT invent metrics");
    expect(prompt).toContain("do not have a paid backlink index");
  });

  it("states that a paid backlink index is unavailable", () => {
    // This constraint is what keeps the model from recommending link building
    // it has no data to justify.
    const prompt = buildPrompt([opportunity], { origin: SITE });
    expect(prompt).toContain("do not have a paid backlink index");
  });
});

describe("normaliseReport", () => {
  it("passes through a well-formed report", () => {
    const result = normaliseReport(report(), allowed);
    expect(result.briefs).toHaveLength(1);
    expect(result.briefs[0]!.confidence).toBe(75);
    expect(result.declined[0]!.recommendation).toContain("blog posts");
  });

  it("strips URLs that were never observed", () => {
    const result = normaliseReport(
      report({
        briefs: [
          brief({
            urls: [`${SITE}/services/web-design`, "https://invented-site.com/page"],
          }),
        ],
      }),
      allowed,
    );

    expect(result.briefs[0]!.urls).toEqual([`${SITE}/services/web-design`]);
  });

  it("refuses a plan built entirely on invented URLs", () => {
    expect(() =>
      normaliseReport(
        report({ briefs: [brief({ urls: ["https://invented.com/x"] })] }),
        allowed,
      ),
    ).toThrow(/invented/);
  });

  it("caps the number of briefs", () => {
    const many = Array.from({ length: MAX_BRIEFS + 8 }, () => brief());
    const result = normaliseReport(report({ briefs: many }), allowed);
    expect(result.briefs.length).toBe(MAX_BRIEFS);
  });

  it("rejects malformed output rather than passing it through", () => {
    expect(() => normaliseReport({ summary: "hi" }, allowed)).toThrow();
    // effort outside the enum
    expect(() =>
      normaliseReport(report({ briefs: [brief({ effort: "IMMEDIATELY" as never })] }), allowed),
    ).toThrow();
  });

  it("requires declined and dataGaps to be present", () => {
    // The honesty fields are the point; a model that omits them has not done
    // the analysis, so the schema should refuse it.
    expect(() => normaliseReport({ summary: "x", briefs: [] }, allowed)).toThrow();
  });

  it("accepts an empty brief list when the site is genuinely healthy", () => {
    const result = normaliseReport(report({ briefs: [] }), allowed);
    expect(result.briefs).toHaveLength(0);
  });
});

describe("extractOutputText", () => {
  it("reads structured output content", () => {
    const payload = {
      output: [
        { content: [{ type: "output_text", text: '{"summary":"ok"}' }] },
      ],
    };
    expect(extractOutputText(payload)).toBe('{"summary":"ok"}');
  });

  it("falls back to output_text", () => {
    expect(extractOutputText({ output_text: "plain" })).toBe("plain");
  });

  it("throws when nothing usable is present", () => {
    expect(() => extractOutputText({ output: [] })).toThrow();
    expect(() => extractOutputText(null)).toThrow();
    expect(() => extractOutputText({})).toThrow();
  });
});

describe("StrategicReportSchema", () => {
  it("constrains confidence to a real percentage", () => {
    expect(() =>
      StrategicReportSchema.parse(report({ briefs: [brief({ confidence: 140 })] })),
    ).toThrow();
  });
});