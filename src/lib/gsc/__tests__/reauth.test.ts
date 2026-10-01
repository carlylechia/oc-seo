import { describe, it, expect } from "vitest";
import {
  needsReauthentication,
  ReauthenticationRequiredError,
  RECONNECT_HINT,
} from "@/lib/gsc/service";
import { OAuthError } from "@/lib/gsc/oauth";
import { TokenEncryptionError } from "@/lib/gsc/crypto";

describe("needsReauthentication", () => {
  it("identifies a credential that must be replaced", () => {
    expect(
      needsReauthentication(new ReauthenticationRequiredError("revoked")),
    ).toBe(true);
  });

  it("does not treat ordinary failures as reconnection problems", () => {
    // A network blip or a 500 must not offer "Reconnect" — that would send
    // users to re-authorise for no reason.
    expect(needsReauthentication(new Error("boom"))).toBe(false);
    expect(needsReauthentication(new OAuthError("bad client secret"))).toBe(false);
    expect(needsReauthentication(new OAuthError("rate limited", 429))).toBe(false);
  });

  it("survives non-error values", () => {
    expect(needsReauthentication(null)).toBe(false);
    expect(needsReauthentication("string")).toBe(false);
  });
});

describe("reconnect messaging", () => {
  it("the hint tells the user what to do rather than what broke", () => {
    // The original failure surfaced as "Stored token is malformed", which
    // describes the symptom and offers no action.
    expect(RECONNECT_HINT).toMatch(/Reconnect/i);
    expect(RECONNECT_HINT).not.toMatch(/malformed/i);
  });

  it("the error carries a cause for logging without leaking detail to the user", () => {
    const cause = new TokenEncryptionError("Stored token is malformed.");
    const error = new ReauthenticationRequiredError("Reconnect to resume.", { cause });
    expect(error.cause).toBe(cause);
    // The user-facing message must not expose the crypto detail.
    expect(error.message).not.toMatch(/malformed/i);
  });
});