import { describe, expect, it } from "vitest";
import { isHttpHref } from "../urls";
import { monthStartUtc, planRefused, trialExpiredResponse } from "../plan-gate";

/**
 * Small guards, pinned exactly. Each of these is a one-line decision the
 * whole workspace trusts — a regression here silently reopens rendering
 * untrusted schemes or misdates a quota window.
 */

describe("isHttpHref", () => {
  it.each([
    "https://example.com/page",
    "http://example.com/",
    "https://example.com:443/x",
  ])("links %s", (url) => {
    expect(isHttpHref(url)).toBe(true);
  });

  it.each([
    "javascript:alert(1)",
    "JaVaScRiPt:alert(1)",
    "data:text/html,<h1>hi</h1>",
    "ftp://example.com/file",
    "file:///etc/passwd",
    "https://user:pass@example.com/",
    "not a url",
    "",
  ])("refuses %s", (url) => {
    expect(isHttpHref(url)).toBe(false);
  });
});

describe("monthStartUtc", () => {
  it("returns midnight of the first, UTC, regardless of local zone", () => {
    expect(monthStartUtc(new Date("2026-03-15T12:00:00Z"))).toEqual(
      new Date("2026-03-01T00:00:00Z"),
    );
    expect(monthStartUtc(new Date("2026-01-01T00:00:00Z"))).toEqual(
      new Date("2026-01-01T00:00:00Z"),
    );
  });
});

describe("planRefused", () => {
  it("is a 403 carrying the reason and the upgrade flag the UI keys on", async () => {
    const response = planRefused("Too many sites.");
    expect(response.status).toBe(403);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body.error).toBe("Too many sites.");
    expect(body.upgrade).toBe(true);
  });
});

describe("trialExpiredResponse", () => {
  it("names the end date in British format when known", async () => {
    const response = trialExpiredResponse(new Date("2026-02-01T00:00:00Z"));
    expect(response.status).toBe(403);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body.error).toContain("1 February 2026");
    expect(body.upgrade).toBe(true);
  });

  it("still refuses without a stored date", async () => {
    const response = trialExpiredResponse(null);
    expect(response.status).toBe(403);
  });
});
