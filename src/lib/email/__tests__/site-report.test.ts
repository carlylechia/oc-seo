import { describe, expect, it } from "vitest";
import { buildReportModel, type BuildReportInput } from "@/lib/report/model";
import { buildSiteReportEmail } from "../site-report";

function model(overrides: Partial<BuildReportInput> = {}) {
  return buildReportModel({
    site: { id: "site_1", origin: "https://example.com", name: "Example Co" },
    generatedAt: new Date("2026-10-02T10:00:00Z"),
    crawl: {
      id: "crawl_1",
      status: "COMPLETE",
      score: 72,
      pagesCrawled: 5,
      pagesFailed: 0,
      createdAt: new Date("2026-10-01T10:00:00Z"),
    },
    issues: [
      {
        ruleCode: "missing-title",
        severity: "HIGH",
        message: "Page has no title",
        detail: null,
        pageUrl: "https://example.com/a",
      },
    ],
    opportunities: [],
    keywords: [],
    competitors: [],
    competitorNote: null,
    strategy: null,
    ...overrides,
  });
}

describe("buildSiteReportEmail", () => {
  it("leads with the score and the finding count", () => {
    const email = buildSiteReportEmail({
      to: "client@example.com",
      model: model(),
      senderName: "Chia Carlyle",
      attachmentName: "teChia-SEO-example.com-2026-10-02.pdf",
    });

    expect(email.subject).toBe("example.com SEO report: 72/100, 1 issue");
    expect(email.text).toContain("Score: 72/100");
    expect(email.html).toContain("teChia-SEO-example.com-2026-10-02.pdf");
  });

  it("does not claim a score when the crawl could not measure one", () => {
    const email = buildSiteReportEmail({
      to: "client@example.com",
      model: model({
        crawl: {
          id: "crawl_1",
          status: "COMPLETE",
          score: null,
          pagesCrawled: 0,
          pagesFailed: 3,
          createdAt: new Date("2026-10-01T10:00:00Z"),
        },
      }),
      senderName: "Chia",
      attachmentName: "report.pdf",
    });

    expect(email.subject).toBe("example.com SEO report");
    expect(email.text).toContain("Score: not measured");
    expect(email.html).toMatch(/not a score of zero/i);
  });

  it("escapes the operator's note rather than rendering it as HTML", () => {
    const email = buildSiteReportEmail({
      to: "client@example.com",
      model: model(),
      senderName: "Chia",
      attachmentName: "report.pdf",
      noteText: '<script>alert("x")</script>',
    });

    expect(email.html).not.toContain("<script>");
    expect(email.html).toContain("&lt;script&gt;");
  });

  it("stays transactional: no unsubscribe link and no marketing claim", () => {
    const email = buildSiteReportEmail({
      to: "client@example.com",
      model: model(),
      senderName: "Chia",
      attachmentName: "report.pdf",
    });

    expect(email.html.toLowerCase()).not.toContain("unsubscribe");
    expect(email.text.toLowerCase()).not.toContain("unsubscribe");
    expect(email.html).toContain("It is not a mailing list.");
  });

  it("names the sender so the client knows who chose to send it", () => {
    const email = buildSiteReportEmail({
      to: "client@example.com",
      model: model(),
      senderName: "Chia Carlyle",
      attachmentName: "report.pdf",
    });

    expect(email.text).toContain("Sent by Chia Carlyle");
    expect(email.html).toContain("Chia Carlyle sent you this report");
  });
});
