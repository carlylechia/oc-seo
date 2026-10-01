import { describe, it, expect } from "vitest";
import { describeGoogleError, fetchPerformance, verifyAccess } from "@/lib/gsc/search-console";

describe("describeGoogleError", () => {
  it("pulls the message out of a standard Google error body", () => {
    const body = JSON.stringify({
      error: { code: 403, message: "User does not have sufficient permission.", status: "PERMISSION_DENIED" },
    });
    expect(describeGoogleError(body)).toBe("PERMISSION_DENIED: User does not have sufficient permission.");
  });

  it("handles a bare message", () => {
    expect(describeGoogleError(JSON.stringify({ error: { message: "Quota exceeded" } }))).toBe(
      "Quota exceeded",
    );
  });

  it("falls back to raw text when the body is not JSON", () => {
    expect(describeGoogleError("upstream connect error")).toBe("upstream connect error");
  });

  it("reports when there is no detail at all", () => {
    expect(describeGoogleError("")).toBe("(no detail returned)");
  });
});

describe("fetchPerformance error reporting", () => {
  const window = { startDate: "2026-01-01", endDate: "2026-03-01" };

  it("surfaces Google's message instead of hiding it behind a shape error", async () => {
    // A 200 can carry an error object. Reporting "unexpected shape" loses the
    // only useful information in the response.
    const fetchImpl = async () =>
      new Response(
        JSON.stringify({
          error: { code: 400, message: "Invalid dimension specified", status: "INVALID_ARGUMENT" },
        }),
        { status: 200 },
      );

    await expect(
      fetchPerformance("token", "sc-domain:x.com", window, {
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    ).rejects.toThrow(/INVALID_ARGUMENT: Invalid dimension specified/);
  });

  it("treats a no-data payload as an empty result, not an error", async () => {
    // This is the exact response Search Console returns when a property has no
    // data for the window: an aggregation hint and no rows key. Treating it as
    // a shape error made a valid, quiet property look broken.
    const fetchImpl = async () =>
      new Response(JSON.stringify({ responseAggregationType: "byPage" }), { status: 200 });

    await expect(
      fetchPerformance("token", "sc-domain:x.com", window, {
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    ).resolves.toEqual([]);
  });

  it("handles the byProperty variant too", async () => {
    const fetchImpl = async () =>
      new Response(JSON.stringify({ responseAggregationType: "byProperty" }), { status: 200 });

    await expect(
      fetchPerformance("token", "sc-domain:x.com", window, {
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    ).resolves.toEqual([]);
  });

  it("still throws when the payload is not a recognised shape", async () => {
    // A missing rows key is only "no data" when the aggregation hint is present.
    const fetchImpl = async () => new Response(JSON.stringify({ foo: "bar" }), { status: 200 });

    await expect(
      fetchPerformance("token", "sc-domain:x.com", window, {
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    ).rejects.toThrow(/Unexpected Search Analytics response shape/);
  });

  it("still accepts a normal empty rows array", async () => {
    const fetchImpl = async () =>
      new Response(JSON.stringify({ rows: [] }), { status: 200 });

    await expect(
      fetchPerformance("token", "sc-domain:x.com", window, {
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    ).resolves.toEqual([]);
  });

  it("includes the received payload when the shape is genuinely wrong", async () => {
    const fetchImpl = async () => new Response(JSON.stringify({ something: "else" }), { status: 200 });

    await expect(
      fetchPerformance("token", "sc-domain:x.com", window, {
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    ).rejects.toThrow(/Received:.*something/);
  });

  it("surfaces the detail body on a non-OK response", async () => {
    const fetchImpl = async () =>
      new Response(JSON.stringify({ error: { message: "Rate limit exceeded" } }), { status: 429 });

    await expect(
      fetchPerformance("token", "sc-domain:x.com", window, {
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    ).rejects.toThrow(/429.*Rate limit exceeded/);
  });
});

describe("verifyAccess", () => {
  it("uses a recent window rather than a hardcoded date range", async () => {
    let body: Record<string, unknown> = {};

    const fetchImpl = async (_url: string | URL | Request, init?: RequestInit) => {
      body = JSON.parse(String(init?.body));
      return new Response("{}", { status: 200 });
    };

    await verifyAccess("token", "sc-domain:x.com", fetchImpl as unknown as typeof fetch);

    // Search Console retains 16 months. A fixed 2024 range eventually leaves
    // retention and fails for a reason unrelated to access.
    const start = new Date(String(body.startDate));
    const ageDays = (Date.now() - start.getTime()) / 86_400_000;
    expect(ageDays).toBeLessThan(30);
    expect(body.dataState).toBe("final");
  });

  it("still treats a 400 as readable", async () => {
    const fetchImpl = async () => new Response("{}", { status: 400 });
    await expect(
      verifyAccess("token", "sc-domain:x.com", fetchImpl as unknown as typeof fetch),
    ).resolves.toBe(true);
  });

  it("treats a 403 as a denial", async () => {
    const fetchImpl = async () => new Response("{}", { status: 403 });
    await expect(
      verifyAccess("token", "sc-domain:x.com", fetchImpl as unknown as typeof fetch),
    ).resolves.toBe(false);
  });
});