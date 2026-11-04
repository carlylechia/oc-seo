import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The self-test rule.
 *
 * This is the invariant that keeps a convenience feature from becoming a hole:
 * **no customer-facing message ever leaves through Resend's shared onboarding
 * domain.** That domain silently refuses everything except the API key owner's
 * address, so "let us send while setting up" implemented carelessly means a
 * customer's password reset is attempted through a domain that cannot reach
 * them — and the customer is told it was sent.
 *
 * The rule lives in `selfTestAllowed`, not in the route that calls it, because a
 * route handler is one refactor away from passing the wrong flag.
 */

const KEYS = [
  "RESEND_API_KEY",
  "EMAIL_FROM",
  "EMAIL_SELF_TEST_TO",
  "NEXT_PUBLIC_SITE_URL",
] as const;
const saved: Record<string, string | undefined> = {};

function set(values: Partial<Record<(typeof KEYS)[number], string>>) {
  for (const key of KEYS) {
    if (key in values) {
      if (values[key] === undefined) delete process.env[key];
      else process.env[key] = values[key] as string;
    }
  }
}

async function load() {
  // `brand.ts` reads `NEXT_PUBLIC_SITE_URL` at module load, so the registry has
  // to be dropped for a changed site URL to be visible.
  vi.resetModules();
  return import("../provider");
}

const OWNER = "owner@example.com";

beforeEach(() => {
  for (const key of KEYS) saved[key] = process.env[key];
  set({
    RESEND_API_KEY: "re_test",
    EMAIL_FROM: "Techia <onboarding@resend.dev>",
    NEXT_PUBLIC_SITE_URL: "https://techiadigital.com",
    EMAIL_SELF_TEST_TO: OWNER,
  });
});

afterEach(() => {
  for (const key of KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key] as string;
  }
});

describe("on the onboarding domain", () => {
  it("refuses every customer-facing kind, whatever the recipient", async () => {
    const { selfTestAllowed } = await load();
    for (const kind of ["password_reset", "scan_report", "upgrade_request", "account_created", "site_report"] as const) {
      const result = selfTestAllowed(OWNER, kind);
      expect(result.ok, `${kind} must be refused`).toBe(false);
      // Even to the owner's own address: the rule is about the *kind*, because
      // a customer-facing kind that happens to target the owner today would
      // become a customer-facing send the moment the recipient changes.
      expect(result.ok === false && result.reason).toMatch(/only delivers to the address that owns the API key/i);
    }
  });

  it("permits a test to the allow-listed address", async () => {
    const { selfTestAllowed } = await load();
    expect(selfTestAllowed(OWNER, "test")).toEqual({ ok: true, selfTest: true });
  });

  it("permits a test to the allow-list regardless of the case typed", async () => {
    const { selfTestAllowed } = await load();
    expect(selfTestAllowed("  OWNER@Example.com  ", "test").ok).toBe(true);
  });

  it("refuses a test to any other address", async () => {
    const { selfTestAllowed } = await load();
    const result = selfTestAllowed("customer@example.com", "test");
    expect(result.ok).toBe(false);
    // A near-miss on the allow-list must not pass: these are the checks most
    // likely to be "helpfully" loosened later.
    for (const near of [
      "owner@example.co",
      "xowner@example.com",
      "owner@example.com.evil.test",
      "someone@example.com",
    ]) {
      expect(selfTestAllowed(near, "test").ok, near).toBe(false);
    }
  });

  it("refuses even the test when no allow-list is configured", async () => {
    set({ EMAIL_SELF_TEST_TO: undefined });
    const { selfTestAllowed } = await load();
    const result = selfTestAllowed(OWNER, "test");
    expect(result.ok).toBe(false);
    expect(result.ok === false && result.reason).toMatch(/EMAIL_SELF_TEST_TO/);
  });
});

describe("on a real domain", () => {
  beforeEach(() => {
    set({ EMAIL_FROM: "Techia <reports@techiadigital.com>" });
  });

  it("allows everything, and does not mark it a self-test", async () => {
    const { selfTestAllowed } = await load();
    for (const kind of ["password_reset", "scan_report", "upgrade_request", "test"] as const) {
      expect(selfTestAllowed("anyone@example.com", kind)).toEqual({
        ok: true,
        selfTest: false,
      });
    }
  });

  it("does not consult the allow-list once a real domain is in use", async () => {
    // A leftover EMAIL_SELF_TEST_TO must not silently start restricting real
    // mail. It only exists to unblock the onboarding domain.
    const { selfTestAllowed } = await load();
    expect(selfTestAllowed("customer@example.com", "password_reset").ok).toBe(true);
  });
});

describe("with nothing configured", () => {
  it("refuses with the first problem, for every kind", async () => {
    set({ RESEND_API_KEY: undefined });
    const { selfTestAllowed } = await load();
    for (const kind of ["password_reset", "test"] as const) {
      const result = selfTestAllowed(OWNER, kind);
      expect(result.ok, kind).toBe(false);
      expect(result.ok === false && result.reason).toMatch(/RESEND_API_KEY/);
    }
  });

  it("refuses when the key is present but the sender is not", async () => {
    set({ EMAIL_FROM: undefined });
    const { selfTestAllowed } = await load();
    const result = selfTestAllowed(OWNER, "test");
    expect(result.ok).toBe(false);
    expect(result.ok === false && result.reason).toMatch(/EMAIL_FROM/);
  });
});