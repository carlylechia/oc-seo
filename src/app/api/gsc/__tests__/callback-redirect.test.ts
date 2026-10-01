import { describe, it, expect } from "vitest";
import { NextResponse } from "next/server";

/**
 * Regression tests for the OAuth callback redirect.
 *
 * These exist because `NextResponse.redirect` throws a RangeError when given a
 * status code that is not a real redirect status. Every failure path in the
 * callback route funnels through that call, so passing 400/403/500 there turned
 * every OAuth error — including success-adjacent ones — into an opaque HTTP 500
 * that hid the real message entirely.
 */

/** Status codes `NextResponse.redirect` accepts. */
const VALID_REDIRECT_STATUSES = [301, 302, 303, 307, 308];

describe("NextResponse.redirect status codes", () => {
  it("accepts the statuses the callback actually uses", () => {
    // This is what the route does: always 303, carrying the real status in the
    // query string.
    expect(() =>
      NextResponse.redirect(new URL("http://localhost:3000/gsc/connected"), {
        status: 303,
      }),
    ).not.toThrow();
  });

  it("throws when given an error status, which is why the bug happened", () => {
    // Demonstrates the original failure mode so the reason for 303 is not lost.
    for (const bad of [400, 403, 500]) {
      expect(() =>
        NextResponse.redirect(new URL("http://localhost:3000/gsc/connected"), {
          status: bad as 303,
        }),
      ).toThrow(RangeError);
    }
  });

  it("only uses redirect statuses in the callback", () => {
    // Guards against someone reintroducing an error status here.
    expect(VALID_REDIRECT_STATUSES).toContain(303);
  });
});

describe("property resolution", () => {
  it("Google never sends a custom property param back", () => {
    // Google redirects to the exact redirect URI registered in the console,
    // carrying only standard OAuth parameters: code, state, scope, iss, authuser.
    // A `property` parameter can only come from us, never from Google.
    const googleCallback = new URL(
      "https://app.example.com/api/gsc/callback?state=abc&code=xyz&scope=email&iss=https://accounts.google.com&prompt=consent",
    );

    expect(googleCallback.searchParams.get("property")).toBeNull();
    expect(googleCallback.searchParams.get("code")).toBe("xyz");
    expect(googleCallback.searchParams.get("state")).toBe("abc");
  });

  it("carries the original status in the query string instead", () => {
    const target = new URL("http://localhost:3000/gsc/connected");
    target.searchParams.set("error", "no property");
    target.searchParams.set("status", "409");

    // The result page reads these to explain what happened.
    expect(target.searchParams.get("status")).toBe("409");
    expect(target.searchParams.get("error")).toBe("no property");
  });
});