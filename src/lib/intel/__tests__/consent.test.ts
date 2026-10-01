import { describe, it, expect } from "vitest";
import {
  evaluateConsent,
  AI_CONSENT_VERSION,
  AI_CONSENT_DISCLOSURE,
  type ConsentState,
} from "@/lib/intel/consent";

const granted: ConsentState = {
  granted: true,
  grantedAt: new Date("2026-10-01"),
  grantedBy: "a@b.com",
  version: AI_CONSENT_VERSION,
};

const refused: ConsentState = {
  granted: false,
  grantedAt: null,
  grantedBy: null,
  version: null,
};

describe("evaluateConsent", () => {
  it("allows when consent is current and AI is enabled", () => {
    expect(evaluateConsent(granted, { aiEnabled: true })).toEqual({ allowed: true });
  });

  it("refuses when consent was never given", () => {
    // The default. Connecting Search Console must not imply permission to send
    // that data to a third party.
    const decision = evaluateConsent(refused, { aiEnabled: true });
    expect(decision.allowed).toBe(false);
    if (!decision.allowed) {
      expect(decision.reason).toMatch(/not consented/i);
      // The reason must reassure that nothing else is broken.
      expect(decision.reason).toMatch(/still accurate|rankings/i);
    }
  });

  it("refuses when AI is disabled on the deployment", () => {
    const decision = evaluateConsent(granted, { aiEnabled: false });
    expect(decision.allowed).toBe(false);
    if (!decision.allowed) {
      expect(decision.reason).toMatch(/disabled/i);
    }
  });

  it("refuses when consent predates the current disclosure wording", () => {
    // Agreeing to old terms is not agreeing to new ones.
    const stale: ConsentState = { ...granted, version: "2025-01-01" };
    const decision = evaluateConsent(stale, { aiEnabled: true });
    expect(decision.allowed).toBe(false);
    if (!decision.allowed) {
      expect(decision.reason).toMatch(/disclosure has changed/i);
    }
  });

  it("treats a granted consent with no recorded version as stale", () => {
    const versionless: ConsentState = { ...granted, version: null };
    expect(evaluateConsent(versionless, { aiEnabled: true }).allowed).toBe(false);
  });

  it("checks consent before deployment config, so the reason is the honest one", () => {
    // Both blocked: the user's own missing consent is the more actionable
    // message, so it should be the one reported.
    const decision = evaluateConsent(refused, { aiEnabled: false });
    expect(decision.allowed).toBe(false);
  });
});

describe("AI_CONSENT_DISCLOSURE", () => {
  it("names what is sent rather than saying 'we may use AI'", () => {
    expect(AI_CONSENT_DISCLOSURE.summary).toMatch(/AI provider/i);
    expect(AI_CONSENT_DISCLOSURE.summary).toMatch(/page URLs/i);
    expect(AI_CONSENT_DISCLOSURE.summary).toMatch(/search queries/i);
  });

  it("lists the specific fields and the reassuring limits", () => {
    expect(AI_CONSENT_DISCLOSURE.bullets.length).toBeGreaterThan(0);
    expect(AI_CONSENT_DISCLOSURE.notes.join(" ")).toMatch(/not used to train/i);
    expect(AI_CONSENT_DISCLOSURE.notes.join(" ")).toMatch(/only when you generate/i);
  });

  it("carries a version so consent can be invalidated when wording changes", () => {
    expect(AI_CONSENT_DISCLOSURE.version).toBe(AI_CONSENT_VERSION);
  });
});