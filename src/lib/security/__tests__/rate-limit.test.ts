import { describe, expect, it } from "vitest";
import {
  checkRateLimit,
  clientIp,
  emailScope,
  rateLimitKey,
  rateLimited,
  windowStartMs,
} from "../rate-limit";

/**
 * The abuse boundary: every expensive or public endpoint consults this
 * before spending crawl time, AI tokens, email quota or database rows.
 *
 * Pure helpers are pinned exactly (window math off by one is a bypass);
 * the counter itself is exercised against the real database when one is
 * configured, and skipped otherwise — CI has no database, and a test that
 * needs one must not fail for lacking it.
 */

describe("windowStartMs", () => {
  it("floors to the window boundary", () => {
    expect(windowStartMs(1_700_000_000_123, 60_000)).toBe(1_700_000_000_000 - 1_700_000_000_000 % 60_000);
    expect(windowStartMs(60_000, 60_000)).toBe(60_000);
    expect(windowStartMs(59_999, 60_000)).toBe(0);
  });
});

describe("rateLimitKey", () => {
  it("embeds name, scope and window so buckets never collide", () => {
    expect(rateLimitKey("leads:ip", "1.2.3.4", 1000)).toBe(
      "leads:ip:1.2.3.4:1000",
    );
    expect(rateLimitKey("leads:ip", "1.2.3.4", 2000)).not.toBe(
      rateLimitKey("leads:ip", "1.2.3.4", 1000),
    );
    expect(rateLimitKey("leads:ip", "1.2.3.4", 1000)).not.toBe(
      rateLimitKey("leads:email", "1.2.3.4", 1000),
    );
  });
});

describe("emailScope", () => {
  it("hashes case-insensitively and never contains the address", () => {
    const a = emailScope("User@Example.COM ");
    expect(a).toBe(emailScope("user@example.com"));
    expect(a).not.toContain("user");
    expect(a).toHaveLength(64);
  });
});

describe("clientIp", () => {
  const request = (forwarded: string | null) =>
    new Request("http://x/", forwarded ? { headers: { "x-forwarded-for": forwarded } } : {});

  it("takes the first forwarded address", () => {
    expect(clientIp(request("1.2.3.4, 5.6.7.8"))).toBe("1.2.3.4");
  });

  it("accepts IPv6", () => {
    expect(clientIp(request("2001:db8::1"))).toBe("2001:db8::1");
  });

  it("collapses garbage to one shared bucket instead of minting unlimited ones", () => {
    // An attacker-controlled header must not become unlimited partitions.
    expect(clientIp(request("not-an-ip"))).toBe("unknown");
    expect(clientIp(request(""))).toBe("unknown");
    expect(clientIp(request("1.2.3.4; DROP"))).toBe("unknown");
  });
});

describe("rateLimited", () => {
  it("returns 429 with Retry-After and no quota details", async () => {
    const response = rateLimited(61_000);
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("61");
    const body = (await response.json()) as Record<string, unknown>;
    expect(body.error).toBeTruthy();
    expect(JSON.stringify(body)).not.toMatch(/leads|audits|max|quota/i);
  });
});

describe.runIf(process.env.DATABASE_URL)("checkRateLimit", () => {
  // Database-backed: skipped where no database is configured (CI runs the
  // pure suite only). Run locally with DATABASE_URL set to exercise these.
  it("allows then denies across the boundary, with reset timing", async () => {
    const rule = {
      name: `test:${Date.now()}:${Math.random()}`,
      scope: "s1",
      max: 2,
      windowMs: 60_000,
    };
    const first = await checkRateLimit(rule);
    expect(first.allowed).toBe(true);
    expect(first.remaining).toBe(1);

    const second = await checkRateLimit(rule);
    expect(second.allowed).toBe(true);
    expect(second.remaining).toBe(0);

    const third = await checkRateLimit(rule);
    expect(third.allowed).toBe(false);
    expect(third.remaining).toBe(0);
    expect(third.resetMs).toBeGreaterThan(0);
    expect(third.resetMs).toBeLessThanOrEqual(60_000);
  }, 30_000);

  it("isolates scopes from each other", async () => {
    const name = `test:${Date.now()}:${Math.random()}`;
    const rule = (scope: string) => ({ name, scope, max: 1, windowMs: 60_000 });
    expect((await checkRateLimit(rule("a"))).allowed).toBe(true);
    expect((await checkRateLimit(rule("a"))).allowed).toBe(false);
    expect((await checkRateLimit(rule("b"))).allowed).toBe(true);
  }, 30_000);
});
