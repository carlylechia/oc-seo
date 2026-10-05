import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Email readiness: which of four broken states is this deployment in?
 *
 * These four states were previously indistinguishable. Every one of them
 * produced "Email is not configured on this deployment", and two of them
 * (no key, unverified domain) mean the customer silently gets nothing while the
 * product reports success. The whole value of this module is telling them apart,
 * so the distinctions are pinned here.
 *
 * `sending` is the load-bearing field and it is deliberately *narrower* than
 * "keys present": the onboarding domain is configured and will not deliver to a
 * customer, and calling that working is how a password reset ships broken.
 */

const KEYS = ["RESEND_API_KEY", "EMAIL_FROM", "NEXT_PUBLIC_SITE_URL"] as const;
const saved: Record<string, string | undefined> = {};

function set(values: Partial<Record<(typeof KEYS)[number], string>>) {
  for (const key of KEYS) {
    if (key in values) {
      if (values[key] === undefined) delete process.env[key];
      else process.env[key] = values[key] as string;
    }
  }
}

/**
 * Imported per-test rather than once, because `SITE_URL` is read at module load
 * in `brand.ts` — so changing `NEXT_PUBLIC_SITE_URL` has to come with a fresh
 * module registry to be visible here.
 */
async function readiness() {
  // `vi.resetModules()` is required, not decorative: `brand.ts` computes
  // `SITE_URL` at module load, so without dropping the registry a changed
  // `NEXT_PUBLIC_SITE_URL` would still return the value from the first import
  // and the slug tests would pass against stale data — or fail for the wrong
  // reason, which is worse.
  vi.resetModules();
  const mod = await import("../readiness");
  return mod.emailReadiness();
}

beforeEach(() => {
  for (const key of KEYS) saved[key] = process.env[key];
  // A healthy baseline every test perturbs, rather than an empty one that makes
  // the unhappy path pass for the wrong reason.
  set({
    RESEND_API_KEY: "re_test_key",
    EMAIL_FROM: "Techia SEO <reports@techiadigital.com>",
    NEXT_PUBLIC_SITE_URL: "https://techiadigital.com",
  });
});

afterEach(() => {
  for (const key of KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key] as string;
  }
});

describe("a correctly configured deployment", () => {
  it("reports that it is sending, with no problems", async () => {
    // `problems` empty is the claim that matters: it is what the console turns
    // into "N to fix", and a configured deployment must never show a red count.
    // `steps` is deliberately not empty — the DNS guidance is what an operator
    // reads immediately after buying a domain.
    const r = await readiness();
    expect(r.sending).toBe(true);
    expect(r.problems).toEqual([]);
    expect(r.steps.join(" ")).toMatch(/Resend/);
  });

  it("extracts the sender domain out of a display-name form", async () => {
    const r = await readiness();
    expect(r.fromDomain).toBe("techiadigital.com");
    expect(r.siteDomain).toBe("techiadigital.com");
    expect(r.fromDomainDiffers).toBe(false);
  });

  it("accepts a bare address with no display name", async () => {
    set({ EMAIL_FROM: "reports@techiadigital.com" });
    expect((await readiness()).sending).toBe(true);
  });
});

describe("missing keys", () => {
  it("says RESEND_API_KEY is the thing to fix, and how", async () => {
    set({ RESEND_API_KEY: undefined });
    const r = await readiness();
    expect(r.sending).toBe(false);
    expect(r.hasApiKey).toBe(false);
    expect(r.problems.join(" ")).toMatch(/RESEND_API_KEY/);
    expect(r.steps.join(" ")).toMatch(/resend\.com/i);
  });

  it("treats a whitespace-only key as missing", async () => {
    // Not paranoia: a copy-paste that lands as " " is the single most likely
    // paste mistake, and it must not read as configured.
    set({ RESEND_API_KEY: "   " });
    expect((await readiness()).hasApiKey).toBe(false);
  });

  it("says EMAIL_FROM is the thing to fix, and how", async () => {
    set({ EMAIL_FROM: undefined });
    const r = await readiness();
    expect(r.sending).toBe(false);
    expect(r.hasFrom).toBe(false);
    expect(r.steps.join(" ")).toMatch(/EMAIL_FROM/);
  });

  it("calls out a sender that is not an address at all", async () => {
    set({ EMAIL_FROM: "Techia SEO" });
    const r = await readiness();
    expect(r.hasFrom).toBe(false);
    expect(r.problems.join(" ")).toMatch(/not a usable sender address/i);
  });
});

describe("Resend's shared onboarding domain", () => {
  it("is configured but NOT sending, because it only reaches the key's owner", async () => {
    // This is the trap. `onboarding@resend.dev` accepts mail to the address that
    // owns the API key and rejects everything else, so it passes every
    // "is it configured" check and fails 100% of customer-facing sends.
    set({ EMAIL_FROM: "Techia <onboarding@resend.dev>" });
    const r = await readiness();
    expect(r.usesOnboardingDomain).toBe(true);
    expect(r.onboardingRestrictsRecipient).toBe(true);
    expect(r.sending).toBe(false);
    expect(r.problems.join(" ")).toMatch(/onboarding domain/i);
  });

  it("recognises the bare resend.dev form too", async () => {
    set({ EMAIL_FROM: "noreply@resend.dev" });
    expect((await readiness()).usesOnboardingDomain).toBe(true);
  });

  it("does not mistake a real subdomain of resend.com for it", async () => {
    // Only the exact onboarding hosts count. Flagging a customer's own domain
    // because it happens to sit under a shared host would be a false alarm on
    // the most important warning this screen gives.
    set({ EMAIL_FROM: "hello@mail.resend.dev" });
    expect((await readiness()).usesOnboardingDomain).toBe(false);
  });
});

describe("an unverified domain", () => {
  it("says it cannot be confirmed from here rather than claiming success", async () => {
    // The whole point: buying a domain and setting EMAIL_FROM is not enough.
    // The honest answer is "I cannot see DNS", plus a step that says what to do.
    const r = await readiness();
    expect(r.sending).toBe(true);
    // A caveat, not a problem: the badge counts problems, and a permanently
    // unfixable red count teaches people to ignore the badge.
    expect(r.problems).toEqual([]);
    expect(r.caveats.join(" ")).toMatch(/cannot be checked from this application/i);
    expect(r.steps.join(" ")).toMatch(/SPF/i);
    expect(r.steps.join(" ")).toMatch(/DKIM/i);
  });
});

describe("the site is still on the deployment slug", () => {
  it("flags it, because every link in every email would say so", async () => {
    set({ NEXT_PUBLIC_SITE_URL: "https://oc-seo.vercel.app" });
    const r = await readiness();
    expect(r.siteIsDeploymentSlug).toBe(true);
    expect(r.problems.join(" ")).toMatch(/deployment slug/i);
    // The reset link in particular must match the origin the customer signs in
    // on, so this is called out specifically rather than in passing.
    expect(r.steps.join(" ")).toMatch(/reset link/i);
  });

  it("notes a sender on a different domain without calling it an error", async () => {
    // Sending reports from a different host to the app is a normal choice — a
    // dedicated sending domain is good practice. It must not read as a warning.
    set({ EMAIL_FROM: "reports@techiaseo.com" });
    const r = await readiness();
    expect(r.fromDomainDiffers).toBe(true);
    expect(r.sending).toBe(true);
    expect(r.problems.join(" ")).not.toMatch(/EMAIL_FROM/);
  });
});

describe("publicEmailMessage", () => {
  it("leaks no infrastructure detail to a stranger", async () => {
    vi.resetModules();
    const { publicEmailMessage } = await import("../readiness");
    set({ RESEND_API_KEY: undefined, EMAIL_FROM: undefined });
    const message = publicEmailMessage();
    expect(message).not.toMatch(/RESEND|EMAIL_FROM|api[_ -]?key|environment|domain/i);
    expect(message.length).toBeGreaterThan(10);
  });

  it("is empty when sending, because there is nothing to apologise for", async () => {
    vi.resetModules();
    const { publicEmailMessage } = await import("../readiness");
    expect(publicEmailMessage()).toBe("");
  });
});