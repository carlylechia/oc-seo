import { describe, it, expect } from "vitest";
import { parseStoredReport } from "@/app/(app)/sites/[id]/report-schema";

const validRow = {
  id: "report-1",
  summary: "Three title rewrites are worth more than any new content.",
  briefs: [
    {
      headline: "Rewrite the title on /services/web-redesign",
      change: "Lead with the price range.",
      impact: "About 687 extra clicks a month.",
      effort: "QUICK_WIN",
      urls: ["https://example.com/services/web-redesign"],
      confidence: 80,
      assumptions: ["No seasonality change"],
    },
  ],
  declined: [{ recommendation: "Start a backlink campaign", reason: "No link data." }],
  dataGaps: ["No conversion data."],
  opportunityCount: 12,
  model: "gpt-4o",
  createdAt: new Date("2026-03-01T10:00:00Z"),
};

describe("parseStoredReport", () => {
  it("parses a well-formed report", () => {
    const report = parseStoredReport(validRow);
    expect(report).not.toBeNull();
    expect(report!.briefs[0]!.effort).toBe("QUICK_WIN");
    expect(report!.declined[0]!.recommendation).toBe("Start a backlink campaign");
  });

  it("coerces a string createdAt from the database", () => {
    // Prisma returns JSON-serialised values through the RSC boundary as dates,
    // but a stored row read as raw JSON gives a string.
    const report = parseStoredReport({ ...validRow, createdAt: "2026-03-01T10:00:00Z" });
    expect(report!.createdAt).toBeInstanceOf(Date);
  });

  it("returns null rather than rendering a half-broken report", () => {
    // A report written by an older schema must degrade to nothing, not crash
    // the page. The computed opportunities below it are unaffected.
    expect(parseStoredReport({ ...validRow, briefs: [{ headline: "incomplete" }] })).toBeNull();
    expect(parseStoredReport({ ...validRow, summary: undefined })).toBeNull();
    expect(parseStoredReport(null)).toBeNull();
    expect(parseStoredReport("a string")).toBeNull();
  });

  it("rejects an out-of-range confidence", () => {
    const broken = {
      ...validRow,
      briefs: [{ ...validRow.briefs[0], confidence: 140 }],
    };
    expect(parseStoredReport(broken)).toBeNull();
  });

  it("accepts a null model for reports written before it was recorded", () => {
    const report = parseStoredReport({ ...validRow, model: null });
    expect(report).not.toBeNull();
    expect(report!.model).toBeNull();
  });
});
