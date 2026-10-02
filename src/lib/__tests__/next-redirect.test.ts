import { describe, expect, it } from "vitest";
import { safeNext, DEFAULT_AFTER_AUTH } from "@/lib/auth/next";

/**
 * Open-redirect protection on the post-authentication destination.
 *
 * These cases are the difference between "sign-in works" and "our sign-in page
 * is a phishing kit that happens to work". Each hostile input below, if accepted,
 * lets an attacker send a signed-in victim to a domain they control while the
 * credential capture happened on ours.
 */

describe("safeNext", () => {
  it("passes a normal in-site path through", () => {
    expect(safeNext("/app")).toBe("/app");
    expect(safeNext("/sites/abc123")).toBe("/sites/abc123");
    expect(safeNext("/app?tab=keywords")).toBe("/app?tab=keywords");
  });

  it("rejects an absolute URL on another origin", () => {
    // The core attack: a convincing lookalike dashboard on the attacker's host.
    expect(safeNext("https://evil.example/login")).toBe(DEFAULT_AFTER_AUTH);
    expect(safeNext("http://evil.example")).toBe(DEFAULT_AFTER_AUTH);
  });

  it("rejects a protocol-relative URL", () => {
    // Starts with "/", so a naive startsWith("/") check would accept it — but the
    // browser resolves "//host" as an absolute URL.
    expect(safeNext("//evil.example/login")).toBe(DEFAULT_AFTER_AUTH);
  });

  it("rejects non-http schemes", () => {
    expect(safeNext("javascript:alert(1)")).toBe(DEFAULT_AFTER_AUTH);
    expect(safeNext("data:text/html,<script>alert(1)</script>")).toBe(
      DEFAULT_AFTER_AUTH,
    );
  });

  it("rejects backslash, which browsers normalise into a host", () => {
    // "/\evil.example" -> "//evil.example" after the browser rewrites the slash.
    expect(safeNext("/\\evil.example")).toBe(DEFAULT_AFTER_AUTH);
    expect(safeNext("/sites/\\evil.example")).toBe(DEFAULT_AFTER_AUTH);
  });

  it("falls back when next is missing or repeated", () => {
    expect(safeNext(undefined)).toBe(DEFAULT_AFTER_AUTH);
    expect(safeNext(null)).toBe(DEFAULT_AFTER_AUTH);
    // A repeated query param parses to an array, not a string. Calling
    // .startsWith on that throws and turns a malformed link into a 500.
    expect(safeNext(["/app", "https://evil.example"])).toBe(DEFAULT_AFTER_AUTH);
  });

  it("rejects an empty string and a bare host", () => {
    expect(safeNext("")).toBe(DEFAULT_AFTER_AUTH);
    expect(safeNext("evil.example")).toBe(DEFAULT_AFTER_AUTH);
  });

  it("honours an explicit fallback", () => {
    expect(safeNext("https://evil.example", "/signin")).toBe("/signin");
  });
});