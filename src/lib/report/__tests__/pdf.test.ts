import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { buildReportModel, type BuildReportInput, type RawIssue } from "../model";
import { renderReportPdf, winAnsi } from "../pdf";

function input(overrides: Partial<BuildReportInput> = {}): BuildReportInput {
  return {
    site: { id: "site_1", origin: "https://example.com", name: "Example Co" },
    generatedAt: new Date("2026-10-02T10:00:00Z"),
    crawl: {
      id: "crawl_1",
      status: "COMPLETE",
      score: 72,
      pagesCrawled: 5,
      pagesFailed: 1,
      createdAt: new Date("2026-10-01T10:00:00Z"),
    },
    issues: [
      {
        ruleCode: "missing-title",
        severity: "HIGH",
        message: "Page has no title",
        detail: { expected: "A unique title" },
        pageUrl: "https://example.com/a",
      },
    ],
    opportunities: [
      {
        type: "CTR_DEFICIT",
        title: "Rewrite the title on /services",
        score: 88,
        impressions: 4000,
        clicks: 12,
        estimatedMonthlyClicks: 140,
        action: "Lead with the price range.",
        rationale: "Ranks 4th with almost no clicks.",
        pages: ["https://example.com/services"],
      },
    ],
    keywords: [
      {
        phrase: "seo agency",
        score: 61,
        action: "WIN_CLICKS_BACK",
        source: "GSC",
        impressions: 1200,
        clicks: 4,
        position: 6.2,
        estimatedMonthlyClicks: 30,
        rationale: "Ranks on page one and earns almost nothing.",
        actionText: "Rewrite the title and description.",
      },
    ],
    competitors: [],
    competitorNote: null,
    strategy: null,
    ...overrides,
  };
}

describe("winAnsi", () => {
  it("keeps the punctuation the product actually writes", () => {
    expect(winAnsi("Needs work — “quoted” • done…")).toBe(
      "Needs work — “quoted” • done…",
    );
  });

  it("replaces characters a standard PDF font cannot encode", () => {
    expect(winAnsi("Café 日本 🚀")).toBe("Café ?? ?");
  });

  it("normalises tabs and newlines instead of dropping them", () => {
    expect(winAnsi("a\tb\nc\r")).toBe("a b\nc");
  });
});

describe("renderReportPdf", () => {
  it("produces a valid PDF with the report metadata", async () => {
    const bytes = await renderReportPdf(buildReportModel(input()));

    expect(bytes.byteLength).toBeGreaterThan(1000);
    expect(Buffer.from(bytes).subarray(0, 5).toString()).toBe("%PDF-");

    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(1);
    expect(doc.getTitle()).toContain("example.com");
    expect(doc.getAuthor()).toContain("teChia SEO");
  });

  it("turns the page instead of overflowing when a report is long", async () => {
    const manyIssues: RawIssue[] = Array.from({ length: 80 }, (_, index) => ({
      ruleCode: `rule-${index}`,
      severity: index % 2 === 0 ? "HIGH" : "LOW",
      message: `Finding number ${index} with enough text to wrap onto another line in the PDF layout engine.`,
      detail: { actual: "https://example.com/a-very-long-url-that-should-wrap-rather-than-run-off-the-page" },
      pageUrl: `https://example.com/page-${index}`,
    }));

    const bytes = await renderReportPdf(
      buildReportModel(input({ issues: manyIssues })),
    );
    const doc = await PDFDocument.load(bytes);

    expect(doc.getPageCount()).toBeGreaterThan(2);
  });

  it("renders a site with no crawl and no sections", async () => {
    const bytes = await renderReportPdf(
      buildReportModel(
        input({
          crawl: null,
          issues: [],
          opportunities: [],
          keywords: [],
          competitors: [],
        }),
      ),
    );

    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(1);
  });

  it("does not throw on a pathological title", async () => {
    const bytes = await renderReportPdf(
      buildReportModel(
        input({
          site: {
            id: "site_1",
            origin: "https://example.com",
            name: "A".repeat(400) + " 🚀 日本語",
          },
          issues: [
            {
              ruleCode: "title-length",
              severity: "MEDIUM",
              message: "T".repeat(900),
              detail: null,
              pageUrl: null,
            },
          ],
        }),
      ),
    );

    expect(bytes.byteLength).toBeGreaterThan(1000);
  });

  it("includes competitor and strategy sections when they have data", async () => {
    const bytes = await renderReportPdf(
      buildReportModel(
        input({
          competitors: [
            {
              label: "competitor.com",
              score: 81,
              pagesCrawled: 12,
              headlines: ["They cover 3 subjects you have no page for"],
              caveat: null,
            },
          ],
          strategy: {
            summary: "Fix the titles first, then the canonical tags.",
            briefs: [
              {
                headline: "Rewrite the /services title",
                change: "Lead with the price range.",
                impact: "About 140 extra clicks a month.",
                effort: "QUICK_WIN",
                confidence: 80,
                urls: ["https://example.com/services"],
              },
            ],
            declined: [
              { recommendation: "Start a link campaign", reason: "No link data." },
            ],
            dataGaps: ["No conversion data."],
            createdAt: new Date("2026-10-01T10:00:00Z"),
            model: "gpt-5",
          },
        }),
      ),
    );

    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(2);
  });
});
