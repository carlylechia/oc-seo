import { describe, it, expect } from "vitest";
import {
  clampWindow,
  toApiDate,
  matchPropertyForOrigin,
  isDomainProperty,
  verifyAccess,
  fetchPerformance,
  listSites,
} from "@/lib/gsc/search-console";

describe("toApiDate", () => {
  it("formats as YYYY-MM-DD in UTC", () => {
    expect(toApiDate(new Date("2026-03-05T12:00:00Z"))).toBe("2026-03-05");
  });
});

describe("clampWindow", () => {
  it("leaves a recent window alone", () => {
    const window = clampWindow({ startDate: "2026-01-01", endDate: "2026-03-01" });
    expect(window).toEqual({ startDate: "2026-01-01", endDate: "2026-03-01" });
  });

  it("clamps a start date older than the 16-month retention window", () => {
    // Search Console returns 400 for data it no longer holds; clamping keeps the
    // sync working instead of failing opaquely.
    const window = clampWindow({ startDate: "2019-01-01", endDate: "2026-03-01" });
    expect(window.startDate).toBe("2024-11-01");
    expect(window.endDate).toBe("2026-03-01");
  });

  it("caps a future end date at today", () => {
    const window = clampWindow({ startDate: "2026-01-01", endDate: "2027-01-01" });
    expect(window.endDate <= toApiDate(new Date())).toBe(true);
  });
});

describe("isDomainProperty", () => {
  it("recognises domain properties", () => {
    expect(isDomainProperty("sc-domain:example.com")).toBe(true);
    expect(isDomainProperty("https://example.com/")).toBe(false);
  });
});

describe("matchPropertyForOrigin", () => {
  const sites = [
    { siteUrl: "https://other.com/", permissionLevel: "s" },
    { siteUrl: "sc-domain:techiadigital.com", permissionLevel: "s" },
  ];

  it("prefers the domain property over a URL prefix", () => {
    const match = matchPropertyForOrigin(sites, "https://www.techiadigital.com");
    expect(match?.siteUrl).toBe("sc-domain:techiadigital.com");
  });

  it("ignores www when matching", () => {
    const match = matchPropertyForOrigin(
      [{ siteUrl: "https://techiadigital.com/" }],
      "https://www.techiadigital.com",
    );
    expect(match?.siteUrl).toBe("https://techiadigital.com/");
  });

  it("returns null when nothing matches", () => {
    expect(matchPropertyForOrigin(sites, "https://unknown.com")).toBeNull();
  });

  it("does not match a different subdomain of the same domain", () => {
    // A URL-prefix property for a subdomain must not be offered for the apex.
    const match = matchPropertyForOrigin(
      [{ siteUrl: "https://blog.techiadigital.com/" }],
      "https://techiadigital.com",
    );
    expect(match).toBeNull();
  });
});

describe("verifyAccess", () => {
  it("accepts a readable property", async () => {
    const ok = await verifyAccess("token", "sc-domain:x.com", async () => new Response("{}", { status: 200 }));
    expect(ok).toBe(true);
  });

  it("accepts 400, which means the request reached the property", async () => {
    const ok = await verifyAccess("token", "sc-domain:x.com", async () => new Response("{}", { status: 400 }));
    expect(ok).toBe(true);
  });

  it("rejects a 403 denial", async () => {
    const ok = await verifyAccess("token", "sc-domain:x.com", async () => new Response("{}", { status: 403 }));
    expect(ok).toBe(false);
  });
});

describe("listSites", () => {
  it("returns the property list", async () => {
    const fetchImpl = async () =>
      new Response(JSON.stringify({ siteEntry: [{ siteUrl: "sc-domain:x.com" }] }), { status: 200 });

    await expect(listSites("token", fetchImpl)).resolves.toHaveLength(1);
  });

  it("defaults to an empty list when the key is absent", async () => {
    const fetchImpl = async () => new Response("{}", { status: 200 });
    await expect(listSites("token", fetchImpl)).resolves.toEqual([]);
  });

  it("throws on an error response", async () => {
    const fetchImpl = async () => new Response("nope", { status: 500 });
    await expect(listSites("token", fetchImpl)).rejects.toThrow(/500/);
  });
});

describe("fetchPerformance", () => {
  it("requests query and page dimensions and normalises the rows", async () => {
    let capturedBody: Record<string, unknown> = {};

    const fetchImpl = async (_url: string | URL | Request, init?: RequestInit) => {
      capturedBody = JSON.parse(String(init?.body));
      return new Response(
        JSON.stringify({
          rows: [
            { keys: ["web design", "https://x.com/services"], clicks: 10, impressions: 100, ctr: 0.1, position: 4 },
          ],
        }),
        { status: 200 },
      );
    };

    const rows = await fetchPerformance("token", "sc-domain:x.com", {
      startDate: "2026-01-01",
      endDate: "2026-03-01",
    }, { fetchImpl: fetchImpl as unknown as typeof fetch });

    expect(capturedBody.dimensions).toEqual(["query", "page"]);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.query).toBe("web design");
  });

  it("follows pagination until a short page is returned", async () => {
    let calls = 0;

    const fetchImpl = async () => {
      calls += 1;
      // First page full, second page short, so the loop must stop.
      const rows =
        calls === 1
          ? Array.from({ length: 25_000 }, (_, i) => ({
              keys: [`q${i}`, `https://x.com/p${i}`],
              clicks: 1,
              impressions: 10,
              ctr: 0.1,
              position: 5,
            }))
          : [{ keys: ["last", "https://x.com/last"], clicks: 1, impressions: 10, ctr: 0.1, position: 5 }];

      return new Response(JSON.stringify({ rows }), { status: 200 });
    };

    const rows = await fetchPerformance("token", "sc-domain:x.com", {
      startDate: "2026-01-01",
      endDate: "2026-03-01",
    }, { maxRows: 30_000, fetchImpl: fetchImpl as unknown as typeof fetch });

    expect(calls).toBe(2);
    expect(rows.length).toBeLessThanOrEqual(30_000);
  });

  it("clamps the window before sending it", async () => {
    let capturedBody: Record<string, unknown> = {};

    const fetchImpl = async (_url: string | URL | Request, init?: RequestInit) => {
      capturedBody = JSON.parse(String(init?.body));
      return new Response(JSON.stringify({ rows: [] }), { status: 200 });
    };

    await fetchPerformance("token", "sc-domain:x.com", {
      startDate: "2015-01-01",
      endDate: "2026-03-01",
    }, { fetchImpl: fetchImpl as unknown as typeof fetch });

    expect(capturedBody.startDate).toBe("2024-11-01");
  });

  it("throws a readable error on failure", async () => {
    const fetchImpl = async () => new Response("forbidden", { status: 403 });
    await expect(
      fetchPerformance("token", "sc-domain:x.com", { startDate: "2026-01-01", endDate: "2026-02-01" }, { fetchImpl: fetchImpl as unknown as typeof fetch }),
    ).rejects.toThrow(/403/);
  });
});