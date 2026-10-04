import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Every `/api` route must authenticate, except the two that legitimately cannot.
 *
 * ## Why this test exists
 *
 * A UI audit found **seven** API routes with no authentication and no owner
 * scoping, in a codebase whose page routes were all correctly scoped. The page
 * layer used `loadOwnedSite` everywhere; the JSON layer silently did not, and
 * nothing had ever called those endpoints without a session, so the gap was
 * invisible to both review and tests.
 *
 * The worst of them chained:
 *
 * ```
 * GET /api/gsc/properties?mode=accounts   → no id needed, returns every Google
 *                                           account id and email
 * PUT /api/gsc/properties {accountId}     → dumps that account's entire
 *                                           Search Console property list
 * ```
 *
 * Two unauthenticated requests, an agency's entire client portfolio.
 *
 * ## What this test does
 *
 * It walks `src/app/api` and requires that every `route.ts` either references an
 * auth helper or is explicitly allowlisted as public. It is a **structural**
 * check, not a behavioural one, because the failure mode is a handler that never
 * thought about auth at all — which no unit test would reach.
 *
 * It deliberately errs toward false positives: a new route that does its own
 * thing will fail this and force the author to say so out loud, in the
 * allowlist, with a reason. That is the intended friction.
 */

const API_DIR = join(process.cwd(), "src", "app", "api");

/** Routes that are public by design. Each needs a reason, not just a name. */
const PUBLIC_ROUTES: Record<string, string> = {
  // Better Auth mounts its own router and enforces its own rules: it needs to
  // be reachable while signed out, since it is what signs you in.
  "auth/[...all]":
    "Better Auth's own handler. It is the sign-in endpoint and must be reachable while signed out; it performs its own authentication.",

  // The free scan is the top of the funnel. It cannot require an account or
  // nobody would ever reach it. It is unauthenticated **by design** and its
  // inputs are SSRF-guarded and Zod-validated in `lib/leads/free-scan.ts`.
  leads: "The public free-scan funnel. Unauthenticated by design; SSRF-guarded and Zod-validated. Does not read any tenant's data.",
};

const AUTH_MARKERS = [
  "requireApiUser",
  "apiUserId",
  "getSession",
  "getCurrentUser",
  "requireSession",
  "loadOwnedSite",
  "loadOwnedSiteIds",
  "ownsSite",
  "isOperator",
  "requireAdminUser",
  "requireSuperadminUser",
  "adminApiUser",
  "superadminApiUser",
];

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (entry === "route.ts") out.push(full);
  }
  return out;
}

describe("API routes authenticate", () => {
  const routes = walk(API_DIR).map((file) => ({
    file,
    key: relative(API_DIR, file).replace(/[\\/]route\.ts$/, ""),
  }));

  it("finds the route tree", () => {
    // If this is 0 the walk is broken and every other assertion here is a lie.
    expect(routes.length).toBeGreaterThan(5);
  });

  it.each(routes.map((r) => [r.key, r.file] as const))(
    "%s authenticates or is declared public",
    (key, file) => {
      if (key in PUBLIC_ROUTES) {
        // The allowlist entry must still explain itself.
        expect(PUBLIC_ROUTES[key]?.length ?? 0).toBeGreaterThan(40);
        return;
      }

      const source = readFileSync(file, "utf8");
      const found = AUTH_MARKERS.filter((marker) => source.includes(marker));

      expect(
        found,
        `Route "${key}" reads or mutates data but never calls an auth helper. ` +
          `Expected one of: ${AUTH_MARKERS.join(", ")}. ` +
          `If this route is genuinely public, add it to PUBLIC_ROUTES with a reason.`,
      ).not.toHaveLength(0);
    },
  );

  it("keeps the public allowlist small and explained", () => {
    // A growing allowlist is how this class of bug comes back. Anything added
    // here should be a deliberate, reviewed decision.
    expect(Object.keys(PUBLIC_ROUTES).length).toBeLessThanOrEqual(3);
    for (const [key, reason] of Object.entries(PUBLIC_ROUTES)) {
      expect(reason.length, `${key} needs a reason`).toBeGreaterThan(40);
      expect(
        routes.some((r) => r.key === key),
        `PUBLIC_ROUTES lists "${key}" but no such route exists. Remove the stale entry.`,
      ).toBe(true);
    }
  });

  it("keeps no allowlist entry whose route has been renamed or deleted", () => {
    // Guards the guard: without this, a deleted route could linger in
    // PUBLIC_ROUTES forever and quietly authorise nothing while looking like a
    // reviewed decision.
    for (const key of Object.keys(PUBLIC_ROUTES)) {
      expect(
        routes.some((r) => r.key === key),
        `stale PUBLIC_ROUTES entry: ${key}`,
      ).toBe(true);
    }
  });

  it("does not let a public route also appear to be guarded", () => {
    // If a route is allowlisted, nobody should be adding auth to it as well —
    // that means the allowlist reason is now wrong and should be re-examined
    // rather than left to rot.
    for (const key of Object.keys(PUBLIC_ROUTES)) {
      const route = routes.find((r) => r.key === key);
      if (!route) continue;
      const source = readFileSync(route.file, "utf8");
      const guarded = AUTH_MARKERS.some((marker) => source.includes(marker));
      expect(
        guarded,
        `"${key}" is in PUBLIC_ROUTES but also references an auth helper. ` +
          `Decide which is true and remove the other.`,
      ).toBe(false);
    }
  });
});