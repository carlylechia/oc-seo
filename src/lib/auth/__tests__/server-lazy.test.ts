import { afterEach, describe, expect, it } from "vitest";

/**
 * The auth module must be importable without secrets.
 *
 * Preview builds died with `Failed to collect page data for
 * /api/auth/[...all]` because `lib/auth/server.ts` threw at module scope when
 * `NODE_ENV=production` and `BETTER_AUTH_SECRET` was absent — and `next build`
 * evaluates every route module with `NODE_ENV` hardcoded to `production`.
 *
 * These tests pin the fixed behaviour: importing is always safe; the refusal
 * happens on *use*, in production, without a secret. If someone moves the
 * guard back to module scope, the second test fails — importing itself throws
 * before `getAuth()` is ever called.
 */
describe("auth server lazy init", () => {
  const savedEnv = { ...process.env };
  const savedNodeEnv = process.env.NODE_ENV;

  /** `process.env.NODE_ENV` is type-read-only, so plain assignment fails the build. */
  function setNodeEnv(value: string): void {
    Object.defineProperty(process.env, "NODE_ENV", {
      value,
      configurable: true,
      writable: true,
    });
  }

  afterEach(async () => {
    process.env = { ...savedEnv };
    setNodeEnv(savedNodeEnv ?? "test");
    const mod = await import("../server");
    mod.resetAuthForTests();
  });

  it("imports without secrets", async () => {
    const mod = await import("../server");
    expect(typeof mod.getAuth).toBe("function");
  });

  it("refuses production use without a secret", async () => {
    const mod = await import("../server");
    mod.resetAuthForTests();
    setNodeEnv("production");
    delete process.env.BETTER_AUTH_SECRET;
    expect(() => mod.getAuth()).toThrow(/BETTER_AUTH_SECRET/);
  });

  it("builds in development without a secret", async () => {
    const mod = await import("../server");
    mod.resetAuthForTests();
    setNodeEnv("development");
    delete process.env.BETTER_AUTH_SECRET;
    expect(() => mod.getAuth()).not.toThrow();
  });

  it("reports configuration honestly", async () => {
    const mod = await import("../server");
    setNodeEnv("production");
    delete process.env.BETTER_AUTH_SECRET;
    expect(mod.isAuthConfigured()).toBe(false);
    process.env.BETTER_AUTH_SECRET = "preview-or-prod-secret-0123456789abcdef";
    expect(mod.isAuthConfigured()).toBe(true);
    setNodeEnv("development");
    delete process.env.BETTER_AUTH_SECRET;
    expect(mod.isAuthConfigured()).toBe(true);
  });
});
