import { headers } from "next/headers";
import { cache } from "react";
import { redirect } from "next/navigation";
import { getAuth, isAuthConfigured } from "@/lib/auth/server";
import { prisma } from "@/lib/db";
import { DEFAULT_PLAN, getPlan, type PlanId } from "@/lib/pricing";

/**
 * Session helpers and — more importantly — the tenant boundary.
 *
 * ## Why this file is the security-critical one
 *
 * Before `Site.ownerId` existed, `loadAllSites` returned every site in the
 * database to anyone who loaded the page. That was fine for one operator and a
 * data leak the moment there were two customers: a signed-in agency account would
 * see a different agency's clients' Search Console queries and audit history.
 *
 * The rule this file enforces: **a site id alone is never sufficient authority
 * to read a site.** Every read is scoped by owner, so the id is a lookup key
 * rather than a capability.
 */

/**
 * Read the current session, or null. Safe to call on a public page.
 *
 * Null covers two cases that must look identical downstream: "no session
 * cookie" and "this environment cannot sign sessions at all" (a preview build
 * with no secrets, or a misconfigured server). Both mean "treat as signed
 * out" — every gate below a null session denies by default, so the failure
 * direction is closed, never open. See `isAuthConfigured`.
 */
export async function getSession() {
  if (!isAuthConfigured()) return null;
  return getAuth().api.getSession({ headers: await headers() });
}

export async function getCurrentUser() {
  const session = await getSession();
  return session?.user ?? null;
}

/**
 * The current session, or a redirect to sign-in.
 *
 * `cache`d because `next/headers` is dynamic and every page that calls this
 * would otherwise re-read the cookie and re-query the session row.
 */
export const requireSession = cache(async () => {
  const session = await getSession();
  if (!session) redirect("/signin");
  return session;
});

/**
 * The signed-in user's plan, resolved from their account.
 *
 * Unknown or missing plan strings fall back to the trial rather than throwing:
 * an account created before pricing existed must still resolve to something real,
 * and silently treating it as a paid plan would be the dangerous direction.
 */
export async function getCurrentPlan() {
  const session = await getSession();
  if (!session) return null;

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { plan: true, trialEndsAt: true, isOperator: true },
  });
  if (!user) return null;

  const valid = (PLANS_HELPER as ReadonlySet<string>).has(user.plan);
  return getPlan(valid ? (user.plan as PlanId) : DEFAULT_PLAN);
}

const PLANS_HELPER: ReadonlySet<string> = new Set([
  "trial",
  "personal",
  "agency",
]);

/** True when the signed-in account is ours to administer. */
export async function isOperator(): Promise<boolean> {
  const user = await getCurrentUser();
  if (!user) return false;
  const row = await prisma.user.findUnique({
    where: { id: user.id },
    select: { isOperator: true },
  });
  return row?.isOperator ?? false;
}

/**
 * Load a site only if the caller may see it.
 *
 * This is the function every site-scoped route must use. Returns null for both
 * "does not exist" and "not yours" — deliberately the same answer, because
 * distinguishing them tells an attacker which site ids are real.
 */
export async function loadOwnedSite<T extends object>(
  siteId: string,
  select: object,
): Promise<(T & { ownerId: string | null }) | null> {
  const session = await getSession();
  if (!session) return null;

  const operator = await isOperator();

  // The operator can reach any site. That is the point of the flag: it is how
  // unowned rows get claimed and how support can look at a customer's problem.
  const site = await prisma.site.findFirst({
    where: operator ? { id: siteId } : { id: siteId, ownerId: session.user.id },
    select: select as never,
  });

  return site as (T & { ownerId: string | null }) | null;
}

/**
 * List the sites the caller owns.
 *
 * The operator additionally sees unowned rows, so a freshly crawled site that
 * predates the migration is claimable rather than invisible.
 */
export async function loadOwnedSiteIds(): Promise<string[]> {
  const session = await getSession();
  if (!session) return [];

  if (await isOperator()) {
    const rows = await prisma.site.findMany({ select: { id: true } });
    return rows.map((r) => r.id);
  }

  const rows = await prisma.site.findMany({
    where: { ownerId: session.user.id },
    select: { id: true },
  });
  return rows.map((r) => r.id);
}

/** Assign a site to an account. Used on claim and on first crawl. */
export async function claimSite(siteId: string) {
  const session = await requireSession();

  const site = await prisma.site.findFirst({
    where: { id: siteId, ownerId: session.user.id },
    select: { id: true },
  });
  if (!site) return false;

  await prisma.site.update({
    where: { id: siteId },
    data: { ownerId: session.user.id },
  });
  return true;
}
