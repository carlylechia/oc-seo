import { describe, it, expect } from "vitest";
import {
  normaliseGscRows,
  normaliseGscExport,
  parseGscCsv,
} from "@/lib/intel/gsc";

const SITE = "https://techiadigital.com";

describe("parseGscCsv", () => {
  it("parses simple rows", () => {
    const rows = parseGscCsv("a,b\n1,2\n3,4");
    expect(rows).toEqual([
      ["a", "b"],
      ["1", "2"],
      ["3", "4"],
    ]);
  });

  it("handles commas and quotes inside fields", () => {
    const rows = parseGscCsv('query,page\n"web design, agency","/a"\n"say ""hi""","/b"');
    expect(rows[1]).toEqual(["web design, agency", "/a"]);
    expect(rows[2]).toEqual(['say "hi"', "/b"]);
  });

  it("strips the UTF-8 BOM so the first header is readable", () => {
    // GSC exports include a BOM; without stripping it every header lookup fails.
    const rows = parseGscCsv("\uFEFFquery,clicks\ntest,5");
    expect(rows[0]?.[0]).toBe("query");
  });

  it("drops trailing blank lines", () => {
    expect(parseGscCsv("a,b\n1,2\n\n\n")).toHaveLength(2);
  });
});

describe("normaliseGscRows", () => {
  it("maps API rows to internal shape", () => {
    const rows = normaliseGscRows(
      [{ keys: ["web design", "https://techiadigital.com/services"], clicks: 40, impressions: 5000, ctr: 0.008, position: 2.1 }],
      SITE,
    );

    expect(rows).toHaveLength(1);
    expect(rows[0]!.query).toBe("web design");
    expect(rows[0]!.page).toBe("https://techiadigital.com/services");
    expect(rows[0]!.position).toBeCloseTo(2.1);
  });

  it("resolves relative page paths against the origin", () => {
    const rows = normaliseGscRows(
      [{ keys: ["q", "/about"], clicks: 1, impressions: 10, ctr: 0.1, position: 5 }],
      SITE,
    );
    expect(rows[0]!.page).toBe("https://techiadigital.com/about");
  });

  it("rejects rows that do not have both dimensions", () => {
    // Silently accepting a query-only export would attribute performance to the
    // wrong page, which is worse than failing loudly.
    expect(() =>
      normaliseGscRows(
        [{ keys: ["just a query"], clicks: 1, impressions: 10, ctr: 0.1, position: 3 }],
        SITE,
      ),
    ).toThrow(/query, page/);
  });

  it("rejects a malformed payload", () => {
    expect(() => normaliseGscRows([{ clicks: 1 }], SITE)).toThrow();
  });
});

describe("normaliseGscExport", () => {
  it("parses a GSC CSV export", () => {
    const csv = [
      "Top query,Top page,Clicks,Impressions,CTR,Position",
      "web design agency,/services,40,5000,0.8%,2.1",
      "seo services,/blog/seo,12,800,1.5%,4.4",
    ].join("\n");

    const rows = normaliseGscExport(csv, SITE);

    expect(rows).toHaveLength(2);
    expect(rows[0]!.query).toBe("web design agency");
    expect(rows[0]!.page).toBe("https://techiadigital.com/services");
    // "0.8%" must become 0.008, not 0.8.
    expect(rows[0]!.ctr).toBeCloseTo(0.008);
    expect(rows[0]!.impressions).toBe(5000);
  });

  it("accepts JSON in both bare-array and { rows } form", () => {
    const bare = JSON.stringify([
      { keys: ["q", "/a"], clicks: 1, impressions: 10, ctr: 0.1, position: 3 },
    ]);
    const wrapped = JSON.stringify({ rows: JSON.parse(bare) });

    expect(normaliseGscExport(bare, SITE)).toHaveLength(1);
    expect(normaliseGscExport(wrapped, SITE)).toHaveLength(1);
  });

  it("explains which column is missing", () => {
    expect(() => normaliseGscExport("query,page\nfoo,/a", SITE)).toThrow(/missing/i);
  });

  it("rejects unrecognised JSON shapes", () => {
    expect(() => normaliseGscExport('{"unexpected": true}', SITE)).toThrow(/Unrecognised/);
  });
});