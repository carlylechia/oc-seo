import { describe, expect, it } from "vitest";
import { buildScanReport } from "../scan-report";
// `escapeHtml` moved to the shared frame when the templates gained one. The
// assertions below are unchanged; only the import path is.
import { escapeHtml } from "../template";
import { brandIssues } from "../../leads/brand-issues";

const base = {
  to: "owner@example.com",
  origin: "https://example.com",
  hostname: "example.com",
  score: 62,
  pagesCrawled: 10,
  pagesFailed: 0,
  reportUrl: "https://techiaseo.com/scan/abc123",
  marketingOptIn: false,
  topFindings: [
    { message: "5 pages are missing a meta description", severity: "HIGH" },
    { message: "Title is 78 characters and will be truncated", severity: "MEDIUM" },
  ],
};

describe("scan report email", () => {
  it("leads with the score and the page count", () => {
    const mail = buildScanReport(base);
    expect(mail.subject).toContain("62/100");
    expect(mail.html).toContain("62/100");
    expect(mail.html).toContain("10 pages");
  });

  it("includes the report link in both parts", () => {
    // A plain-text alternative matters: without one the message degrades to raw
    // HTML in clients that do not render it, which is also a spam signal.
    const mail = buildScanReport(base);
    expect(mail.html).toContain(base.reportUrl);
    expect(mail.text).toContain(base.reportUrl);
  });

  it("offers a usable plain-text alternative", () => {
    const text = buildScanReport(base).text;
    expect(text).not.toContain("<");
    expect(text.split("\n").length).toBeGreaterThan(8);
  });

  it("orders findings most severe first", () => {
    const mail = buildScanReport({
      ...base,
      topFindings: [
        { message: "A low severity thing", severity: "LOW" },
        { message: "A critical thing", severity: "CRITICAL" },
      ],
    });

    expect(mail.text.indexOf("A critical thing")).toBeLessThan(
      mail.text.indexOf("A low severity thing"),
    );
  });

  it("shows at most five findings", () => {
    const mail = buildScanReport({
      ...base,
      topFindings: Array.from({ length: 9 }, (_, i) => ({
        message: `Finding ${i}`,
        severity: "MEDIUM",
      })),
    });

    const shown = mail.text.split("\n").filter((l) => l.startsWith("- ["));
    expect(shown).toHaveLength(5);
    // Says how many are being held back, rather than implying five is all there is.
    expect(mail.html).toContain("Plus 4 more");
  });

  it("does not use urgency language", () => {
    // Fake urgency is how a transactional report starts landing in spam, and it
    // is not true — the scan found what it found.
    const mail = buildScanReport(base);
    for (const word of ["urgent", "act now", "limited time", "expires", "hurry"]) {
      expect(mail.text.toLowerCase()).not.toContain(word);
      expect(mail.html.toLowerCase()).not.toContain(word);
    }
  });

  it("states the limit rather than implying a ranking promise", () => {
    const mail = buildScanReport(base);
    expect(mail.text).toMatch(/not a promise/i);
    expect(mail.text).toMatch(/backlinks/);
  });

  it("says the report was requested, and does not fake an unsubscribe", () => {
    // A "stop receiving these" link on a report someone explicitly asked for
    // trains people to distrust the sender.
    const mail = buildScanReport(base);
    expect(mail.text).toMatch(/you asked for this report/i);
    expect(mail.text.toLowerCase()).not.toContain("unsubscribe");
    expect(mail.html.toLowerCase()).not.toContain("unsubscribe");
  });

  it("mentions marketing status honestly, in both directions", () => {
    expect(buildScanReport(base).text).toMatch(/not signed up for product email/i);
    expect(buildScanReport({ ...base, marketingOptIn: true }).text).not.toMatch(
      /not signed up/i,
    );
  });

  it("singularises correctly for a one-page scan", () => {
    const mail = buildScanReport({ ...base, pagesCrawled: 1 });
    expect(mail.text).toContain("crawled 1 page and");
  });

  it("survives no findings at all", () => {
    const mail = buildScanReport({ ...base, topFindings: [] });
    expect(mail.text).toContain("found 0 things worth fixing");
    expect(mail.subject).toContain("0 issues");
  });
});

describe("escaping", () => {
  it("neutralises a tag in a page-derived finding", () => {
    // Finding messages can contain page titles, which can contain markup. Without
    // this, a hostile page title would inject into the email we send.
    const mail = buildScanReport({
      ...base,
      topFindings: [
        { message: 'Title contains <script>alert(1)</script> on /x', severity: "HIGH" },
      ],
    });

    expect(mail.html).not.toContain("<script>alert(1)</script>");
    expect(mail.html).toContain("&lt;script&gt;");
  });

  it("handles every character that matters in HTML", () => {
    expect(escapeHtml(`<a href="x">&'</a>`)).toBe(
      "&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;",
    );
  });
});

describe("evidence formatting", () => {
  it("labels the fields a reader cares about", () => {
    expect(brandIssues({ actual: 12, expected: 50, selector: "meta.description" })).toEqual([
      "Found: 12",
      "Should be: 50",
      "Element: meta.description",
    ]);
  });

  it("keeps an unrecognised field rather than dropping evidence", () => {
    // Losing a field silently is worse than showing it without a pretty label.
    expect(brandIssues({ customThing: "value" })).toEqual(["customThing: value"]);
  });

  it("ignores null, undefined and empty values", () => {
    expect(brandIssues({ actual: null, expected: undefined, selector: "  " })).toEqual([]);
  });

  it("returns nothing for a non-object", () => {
    expect(brandIssues(null)).toEqual([]);
    expect(brandIssues("a string")).toEqual([]);
    expect(brandIssues(undefined)).toEqual([]);
  });

  it("truncates a pathological value", () => {
    const [line] = brandIssues({ actual: "x".repeat(500) });
    expect(line!.length).toBeLessThan(160);
    expect(line).toContain("…");
  });
});
