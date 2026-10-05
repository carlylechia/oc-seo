import { headers } from "next/headers";
import { cache } from "react";
import { redirect } from "next/navigation";
import { getAuth, isAuthConfigured } from "@/lib/auth/server";
import { prisma } from "@/lib/db";
import {
  DEFAULT_PLAN,
  PLANS,
  getPlan,
  trialStatus,
  type Plan,
  type PlanId,
  type TrialStatus,
} from "@/lib/pricing";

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
 * Everything the shell, dashboard and profile need about the signed-in
 * account, in one query.
 *
 * One function rather than three separate reads because the layout, the
 * dashboard hero and the profile page all need the same row: splitting it
 * would be three round-trips for one account. The trial dates come straight
 * from the database — the plan column is the entitlement store until checkout
 * exists, edited by the operator (see `scripts/set-plan.ts`), and this is
 * where that edit becomes visible.
 */
export interface AccountSummary {
  id: string;
  name: string;
  email: string;
  planId: PlanId;
  plan: Plan;
  trial: TrialStatus;
  isOperator: boolean;
  isAdmin: boolean;
}

export async function getAccountSummary(): Promise<AccountSummary | null> {
  const session = await getSession();
  if (!session) return null;

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: {
      id: true,
      name: true,
      email: true,
      plan: true,
      trialEndsAt: true,
      createdAt: true,
      isOperator: true,
      isAdmin: true,
    },
  });
  if (!user) return null;

  // The database column is a `Plan` enum, so a value outside it cannot be
  // stored at all. What this guards against is the remaining drift case: a
  // fourth value added to the schema but not to `PLANS`. Failing a login over
  // that would turn a pricing mistake into an outage, and failing *open* would
  // grant limits nobody priced, so the trial is the safe direction.
  const planId = KNOWN_PLANS.has(user.plan) ? (user.plan as PlanId) : DEFAULT_PLAN;

  return {
    id: user.id,
    // The name is required at signup, so this is a fallback for rows that
    // predate the requirement — never a guess shown to someone else.
    name: user.name || user.email,
    email: user.email,
    planId,
    plan: getPlan(planId),
    trial: trialStatus({
      planId,
      trialEndsAt: user.trialEndsAt,
      createdAt: user.createdAt,
    }),
    isOperator: user.isOperator,
    isAdmin: user.isAdmin,
  };
}

/**
 * The signed-in user's plan, resolved from their account.
 *
 * Unknown or missing plan strings fall back to the trial rather than throwing:
 * an account created before pricing existed must still resolve to something real,
 * and silently treating it as a paid plan would be the dangerous direction.
 */
export async function getCurrentPlan(): Promise<Plan | null> {
  const summary = await getAccountSummary();
  return summary?.plan ?? null;
}

/** Derived from `PLANS`, never hand-written, so the two cannot disagree. */
const KNOWN_PLANS: ReadonlySet<string> = new Set(PLANS.map((p) => p.id));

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


