import { describe, it, expect } from "vitest";
import { supportsReasoningEffort } from "@/lib/intel/strategy";
import { explainOpenAiError } from "@/lib/intel/report";

describe("supportsReasoningEffort", () => {
  it("recognises the current reasoning model families", () => {
    for (const model of ["gpt-6-astra", "gpt-6.1-sol", "gpt-6-luna", "gpt-5.5", "o3", "o4-mini"]) {
      expect(supportsReasoningEffort(model)).toBe(true);
    }
  });

  it("rejects models that do not accept the parameter", () => {
    // gpt-4o is the one that caused the reported 400: it never supported
    // reasoning settings, and sending them was a hard error.
    for (const model of ["gpt-4o", "gpt-4o-mini", "gpt-4.1", "gpt-4-turbo", "gpt-3.5-turbo"]) {
      expect(supportsReasoningEffort(model)).toBe(false);
    }
  });

  it("is not fooled by a model name that merely contains a family prefix", () => {
    expect(supportsReasoningEffort("my-gpt-6-clone")).toBe(false);
    expect(supportsReasoningEffort("gpt-60")).toBe(false);
  });

  it("is case and whitespace insensitive", () => {
    expect(supportsReasoningEffort("  GPT-6.1-SOL ")).toBe(true);
  });

  it("keeps working as new point releases ship", () => {
    // Matching on the family prefix means gpt-6.2-sol works without a code change.
    expect(supportsReasoningEffort("gpt-6.2-sol")).toBe(true);
    expect(supportsReasoningEffort("gpt-6.1-sol-preview")).toBe(true);
  });
});

describe("explainOpenAiError", () => {
  const body = (message: string) => JSON.stringify({ error: { message } });

  it("explains the reasoning-parameter failure in plain terms", () => {
    // The exact error the user hit.
    const message = explainOpenAiError(
      body("Unsupported parameter: 'reasoning.effort' is not supported with this model."),
      "gpt-4o",
    );
    expect(message).toMatch(/does not support reasoning/i);
    expect(message).toMatch(/gpt-6\.1-sol/);
    // Still carries the original for anyone who needs it.
    expect(message).toMatch(/Unsupported parameter/);
  });

  it("explains a retired or mistyped model", () => {
    const message = explainOpenAiError(
      body("The model `gpt-4o` does not exist or you do not have access to it."),
      "gpt-4o",
    );
    expect(message).toMatch(/not available on this API key/i);
    expect(message).toMatch(/retired or mistyped/i);
  });

  it("explains a bad key", () => {
    expect(
      explainOpenAiError(body("Incorrect API key provided: sk-xxx"), "gpt-6.1-sol"),
    ).toMatch(/rejected the API key/i);
  });

  it("explains an exhausted quota", () => {
    expect(
      explainOpenAiError(body("You exceeded your current quota"), "gpt-6.1-sol"),
    ).toMatch(/no remaining credit/i);
  });

  it("explains a rate limit", () => {
    expect(
      explainOpenAiError(body("Rate limit reached for model"), "gpt-6.1-sol"),
    ).toMatch(/rate-limited/i);
  });

  it("falls back to the raw body for anything unrecognised", () => {
    const message = explainOpenAiError(body("Something unusual happened"), "gpt-6.1-sol");
    expect(message).toContain("Something unusual happened");
  });

  it("survives a non-JSON body", () => {
    expect(explainOpenAiError("upstream timeout", "gpt-6.1-sol")).toBe("upstream timeout");
  });
});