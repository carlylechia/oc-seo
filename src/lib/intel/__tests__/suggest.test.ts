import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BRAND } from "@/lib/brand";
import {
  AUTOCOMPLETE_ENABLED,
  expandSeed,
  suggest,
} from "../suggest";
import {
  RateLimitError,
  SUGGEST_LIMIT,
  rateLimited,
  remaining,
  resetRateLimits,
} from "../http-guard";

/**
 * Google's response shape, as observed. Index 1 is the suggestion array; the
 * others are things we deliberately ignore.
 */
function googleResponse(suggestions: string[]): Response {
  return new Response(
    JSON.stringify(["seed", suggestions, [], [], null]),
    { status: 200, headers: { "content-type": "application/json" } },
  );
}

describe("autocomplete gating", () => {
  it("is off unless the environment says otherwise", () => {
    // The default matters more than the flag: an undocumented endpoint that
    // Google's ToS prohibits automating must not run because someone forgot to
    // think about it.
    expect(process.env.ENABLE_KEYWORD_AUTOCOMPLETE).toBeUndefined();
    expect(AUTOCOMPLETE_ENABLED).toBe(false);
  });
});

describe("rate limiting", () => {
  beforeEach(() => resetRateLimits());
  afterEach(() => resetRateLimits());

  it("allows up to the limit then refuses", async () => {
    const calls = async () => rateLimited(async () => "ok", { max: 2, windowMs: 60_000 });

    await expect(calls()).resolves.toBe("ok");
    await expect(calls()).resolves.toBe("ok");
    await expect(calls()).rejects.toBeInstanceOf(RateLimitError);
  });

  it("says how long to wait rather than just refusing", async () => {
    await rateLimited(async () => 1, { max: 1, windowMs: 60_000 });
    await expect(rateLimited(async () => 1, { max: 1, windowMs: 60_000 })).rejects.toThrow(
      /Retry in \d+s/,
    );
  });

  it("reports remaining capacity before a caller commits", () => {
    expect(remaining({ max: 5, windowMs: 60_000 })).toBe(5);
  });

  it("refuses rather than queueing", async () => {
    // Queueing a 34-request expansion behind a limit turns an operator action
    // into an unbounded wait. Refusing lets the caller stop instead.
    await rateLimited(async () => 1, { max: 1, windowMs: 60_000 });
    expect(remaining({ max: 1, windowMs: 60_000 })).toBe(0);
  });

  it("defaults to a limit slow enough not to look automated", () => {
    expect(SUGGEST_LIMIT.max).toBeLessThanOrEqual(30);
    expect(SUGGEST_LIMIT.windowMs).toBeGreaterThanOrEqual(60_000);
  });
});

describe("suggest", () => {
  beforeEach(() => {
    resetRateLimits();
    vi.restoreAllMocks();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    resetRateLimits();
  });

  it("asks for nothing below two characters", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const result = await suggest("a", { market: "en-GB" });

    expect(result).toEqual({ ok: true, suggestions: [] });
    // Google's endpoint returns nothing useful for a single character, so
    // firing the request would burn the rate limit for no output.
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("returns the suggestion array", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      googleResponse(["dental implants manchester", "dental implants cost"]),
    );

    const result = await suggest("dental implants", { market: "en-GB" });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.suggestions).toEqual([
      "dental implants manchester",
      "dental implants cost",
    ]);
  });

  it("identifies itself honestly rather than impersonating a browser", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(googleResponse([]));

    await suggest("dental implants", { market: "en-GB" });

    const headers = fetchSpy.mock.calls[0]![1]!.headers as Record<string, string>;
    // Read from the brand constant rather than a literal, so a rename cannot
    // turn this into a false failure — or worse, leave it asserting a name the
    // product no longer uses.
    expect(headers["user-agent"]).toContain(BRAND.replace(/\s+/g, ""));
    // A Chrome UA string is what a scraper sends; this is not a scraper.
    expect(headers["user-agent"]).not.toMatch(/Chrome|Mozilla/);
  });

  it("sends an explicit market rather than letting Google infer one", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(googleResponse([]));

    await suggest("dental implants", { market: "en-GB" });

    const url = String(fetchSpy.mock.calls[0]![0]);
    expect(url).toContain("hl=en-GB");
    expect(url).toContain("gl=gb");
  });

  it("reports a changed response shape instead of an empty list", async () => {
    // An undocumented endpoint can change without warning. If index 1 is no
    // longer the array, silently returning [] would look like "no keyword ideas
    // exist" — which is a different and much more misleading claim.
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify(["seed", "surprise", [], [], null]), { status: 200 }),
    );

    const result = await suggest("dental implants", { market: "en-GB" });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toMatch(/shape changed/i);
  });

  it("reports an HTTP error rather than pretending there were no results", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("", { status: 429 }));

    const result = await suggest("dental implants", { market: "en-GB" });

    expect(result).toEqual({ ok: false, reason: "HTTP 429" });
  });

  it("never throws, so one bad seed cannot abort an expansion", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("network down"));

    const result = await suggest("dental implants", { market: "en-GB" });

    expect(result.ok).toBe(false);
  });

  it("drops non-string and blank entries", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify(["s", ["real phrase", "", null, 42], [], [], null]), {
        status: 200,
      }),
    );

    const result = await suggest("real", { market: "en-GB" });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.suggestions).toEqual(["real phrase"]);
  });
});

describe("expandSeed", () => {
  beforeEach(() => {
    resetRateLimits();
    vi.restoreAllMocks();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    resetRateLimits();
  });

  it("keeps only suggestions that really contain the seed", async () => {
    // A site called "Acme" must not match "acupuncture". Google's suggestions
    // always extend the prefix, but a changed endpoint might not, and a phrase
    // that merely shares a prefix is not a keyword for this topic.
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      googleResponse(["dental implants manchester", "acupuncture clinic", "dental implants"]),
    );

    const result = await expandSeed("dental implants", {
      market: "en-GB",
      // Keep the test to a couple of requests rather than 34.
      maxTotal: 5,
    });

    expect(result.suggestions).toContain("dental implants manchester");
    expect(result.suggestions).not.toContain("acupuncture clinic");
  });

  it("expands question openers, which carry intent the bare keyword loses", async () => {
    const seen: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      seen.push(String(input));
      return googleResponse([]);
    });

    await expandSeed("dental implants", { market: "en-GB" });

    // searchParams encodes a space as "+", so decode rather than guess at escaping.
    expect(seen.some((u) => new URL(u).searchParams.get("q") === "how dental implants")).toBe(true);
    expect(seen.some((u) => new URL(u).searchParams.get("q") === "what dental implants")).toBe(true);
  });

  it("never returns more than the ceiling", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      googleResponse(Array.from({ length: 10 }, (_, i) => `dental implants variant ${i}`)),
    );

    const result = await expandSeed("dental implants", { market: "en-GB", maxTotal: 12 });

    expect(result.suggestions.length).toBeLessThanOrEqual(12);
  });

  it("sorts longest first so a cap bites the short tail", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      googleResponse([
        "dental implants",
        "dental implants manchester with finance available",
      ]),
    );

    const result = await expandSeed("dental implants", { market: "en-GB" });

    const lengths = result.suggestions.map((s) => s.length);
    expect([...lengths].sort((a, b) => b - a)).toEqual(lengths);
  });

  it("records missed prefixes without failing the whole expansion", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("q=how")) return new Response("", { status: 500 });
      return googleResponse(["dental implants cost uk"]);
    });

    const result = await expandSeed("dental implants", { market: "en-GB" });

    // One branch failed; the rest still produced something.
    expect(result.suggestions).toContain("dental implants cost uk");
    expect(result.missed.length).toBeGreaterThan(0);
  });

  it("stops rather than hammering when the limit is reached", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(googleResponse(["dental implants something"]));

    // 2 requests allowed, but expansion plans 34.
    await expandSeed("dental implants", { market: "en-GB" }).catch(() => undefined);

    const callsAfterFirstExpansion = fetchSpy.mock.calls.length;
    await expandSeed("other seed", { market: "en-GB" }).catch(() => undefined);

    expect(fetchSpy.mock.calls.length).toBe(callsAfterFirstExpansion);
  });
});
