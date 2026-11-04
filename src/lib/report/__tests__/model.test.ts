import { describe, expect, it } from "vitest";
import {
  buildReportModel,
  chooseTopActions,
  groupIssues,
  reportFilename,
  severityCounts,
  type BuildReportInput,
  type RawIssue,
  type ReportOpportunity,
} from "../model";

const site = { id: "site_1", origin: "https://example.com", name: "Example Co" };
const crawl = {
  id: "crawl_1",
  status: "COMPLETE",
  score: 72,
  pagesCrawled: 5,
  pagesFailed: 1,
  createdAt: new Date("2026-10-01T10:00:00Z"),
};

const issues: RawIssue[] = [
  {
    ruleCode: "missing-title",
    severity: "HIGH",
    message: "Page has no title",
    detail: { expected: "A unique title" },
    pageUrl: "https://example.com/b",
  },
  {
    ruleCode: "missing-title",
    severity: "HIGH",
    message: "Page has no title",
    detail: null,
    pageUrl: "https://example.com/a",
  },
  {
    ruleCode: "broken-link",
    severity: "LOW",
    message: "Broken internal link",
    detail: { actual: "404" },
    pageUrl: null,
  },
];

const opportunity: ReportOpportunity = {
  type: "CTR_DEFICIT",
  title: "Rewrite the title on /services",
  score: 88,
  impressions: 4000,
  clicks: 12,
  estimatedMonthlyClicks: 140,
  action: "Lead with the price range.",
  rationale: "Ranks 4th with almost no clicks.",
  pages: ["https://example.com/services"],
};

function input(overrides: Partial<BuildReportInput> = {}): BuildReportInput {
  return {
    site,
    generatedAt: new Date("2026-10-02T10:00:00Z"),
    crawl,
    issues,
    opportunities: [],
    keywords: [],
    competitors: [],
    competitorNote: null,
    strategy: null,
    ...overrides,
  };
}

describe("groupIssues", () => {
  it("collapses repeats into one item and keeps every distinct page", () => {
    const groups = groupIssues(issues);

    expect(groups).toHaveLength(2);
    const titles = groups[0]!;
    expect(titles.ruleCode).toBe("missing-title");
    expect(titles.count).toBe(2);
    expect(titles.pages).toEqual([
      "https://example.com/a",
      "https://example.com/b",
    ]);
  });

  it("sorts worst first, then by rule code", () => {
    const groups = groupIssues([
      ...issues,
      {
        ruleCode: "canonical-missing",
        severity: "CRITICAL",
        message: "No canonical",
        detail: null,
        pageUrl: null,
      },
    ]);

    expect(groups.map((group) => group.severity)).toEqual([
      "CRITICAL",
      "HIGH",
      "LOW",
    ]);
  });

  it("uses the first available evidence without inventing any", () => {
    const groups = groupIssues(issues);
    expect(groups[0]!.evidence).toEqual(["Should be: A unique title"]);
    expect(groups[1]!.evidence).toEqual(["Found: 404"]);
  });
});

describe("severityCounts", () => {
  it("counts individual findings and drops severities with none", () => {
    expect(severityCounts(issues)).toEqual([
      { severity: "HIGH", count: 2 },
      { severity: "LOW", count: 1 },
    ]);
  });
});

describe("chooseTopActions", () => {
  it("prefers measured opportunities when there are any", () => {
    expect(chooseTopActions([opportunity], groupIssues(issues))).toEqual([
      "Lead with the price range.",
    ]);
  });

  it("falls back to the technical findings, not to filler", () => {
    expect(chooseTopActions([], groupIssues(issues))).toEqual([
      "Page has no title",
      "Broken internal link",
    ]);
  });
});

describe("buildReportModel", () => {
  it("assembles the score, counts and shortlist", () => {
    const model = buildReportModel(input({ opportunities: [opportunity] }));

    expect(model.site.hostname).toBe("example.com");
    expect(model.crawl?.band).toEqual({ label: "Needs work", tone: "warn" });
    expect(model.counts).toMatchObject({ issues: 3, rules: 2 });
    expect(model.topActions).toEqual(["Lead with the price range."]);
    expect(model.limitations.join(" ")).toMatch(/not a prediction of rankings/i);
  });

  it("keeps a missing score missing rather than calling it zero", () => {
    const model = buildReportModel(
      input({ crawl: { ...crawl, score: null } }),
    );

    expect(model.crawl?.score).toBeNull();
    expect(model.topActions).toEqual([
      "Page has no title",
      "Broken internal link",
    ]);
  });

  it("renders a site with no crawl at all", () => {
    const model = buildReportModel(
      input({ crawl: null, issues: [], opportunities: [] }),
    );

    expect(model.crawl).toBeNull();
    expect(model.counts).toEqual({ issues: 0, rules: 0, bySeverity: [] });
    expect(model.topActions).toEqual([]);
  });

  it("adds the AI caveat only when a strategy plan is present", () => {
    const without = buildReportModel(input());
    expect(without.limitations.join(" ")).not.toMatch(/AI-generated/i);

    const withStrategy = buildReportModel(
      input({
        strategy: {
          summary: "Fix titles first.",
          briefs: [],
          declined: [],
          dataGaps: [],
          createdAt: new Date(),
          model: "gpt-5",
        },
      }),
    );
    expect(withStrategy.limitations.join(" ")).toMatch(/AI-generated/i);
  });
});

describe("reportFilename", () => {
  it("is safe for a filesystem and stable for the day", () => {
    expect(reportFilename("example.com", new Date("2026-10-02T10:00:00Z"))).toBe(
      "teChia-SEO-example.com-2026-10-02.pdf",
    );
  });

  it("strips characters a filename cannot carry", () => {
    expect(reportFilename("exa mple/co.uk", new Date("2026-10-02T10:00:00Z"))).toBe(
      "teChia-SEO-exa-mple-co.uk-2026-10-02.pdf",
    );
  });
});
