import { NextResponse } from "next/server";
import { getAccountSummary, type AccountSummary } from "@/lib/auth/session";
import { checkAiReports } from "@/lib/pricing";
import { prisma } from "@/lib/db";

/**
 * Plan and trial enforcement at the API boundary.
 *
 * The pricing page and FAQ promise refusals ("the action is refused with a
 * message saying which limit you hit"), so enforcement is not a new
 * restriction — it is the advertised behaviour, finally wired. Every check
 * reads the `plan` column, which the operator edits directly until checkout
 * exists (see `scripts/set-plan.ts`).
 *
 * ## On races
 *
 * Check-then-act across two statements can overshoot under deliberate
 * concurrency: two simultaneous requests both pass the count, then both
 * create. Fully serialising would mean holding a row lock for a minutes-long
 * crawl or AI generation, which trades a bounded overshoot for pool
 * exhaustion — strictly worse. The overshoot is bounded in practice by the
 * per-user rate limits (single-digit in-flight requests), and the next
 * request after the burst sees the true count and refuses. Documented here
 * so nobody mistakes this for an atomic guarantee.
 */

/** Start of the current calendar month, UTC. AI quotas reset on the 1st. */
export function monthStartUtc(now: Date = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

/** 403 with the upgrade path attached. The UI keys its upsell off `upgrade`. */
export function planRefused(reason: string): NextResponse {
  return NextResponse.json({ error: reason, upgrade: true }, { status: 403 });
}

/** 403 for an ended trial. Paid plans never hit this: they have no expiry. */
export function trialExpiredResponse(expiry: Date | null): NextResponse {
  const when = expiry
    ? ` on ${expiry.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}`
    : "";
  return planRefused(
    `Your trial ended${when}. Choose a plan to keep auditing, syncing and generating reports.`,
  );
}

export async function requireAccount(): Promise<AccountSummary | NextResponse> {
  const account = await getAccountSummary();
  if (!account) {
    return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  }
  return account;
}

/**
 * AI reports used this month across all of the caller's sites, against the
 * plan quota. Counted here — not trusted from any client counter.
 */
export async function checkMonthlyAiQuota(
  account: AccountSummary,
): Promise<NextResponse | null> {
  const used = await prisma.strategyReport.count({
    where: {
      site: { ownerId: account.id },
      createdAt: { gte: monthStartUtc() },
    },
  });
  const result = checkAiReports(account.plan, used);
  return result.allowed ? null : planRefused(result.reason ?? "AI report limit reached.");
}

/**
 * Syncs started in the last 24 hours across all of the caller's sites.
 * Google quota and tens of thousands of rows per sync make this the
 * tightest operational limit in the product.
 */
export async function checkDailySyncQuota(
  account: AccountSummary,
): Promise<NextResponse | null> {
  const limit = account.plan.limits.syncsPerDay;
  if (limit === null) return null;
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const used = await prisma.syncRun.count({
    where: { site: { ownerId: account.id }, startedAt: { gte: since } },
  });
  if (used >= limit) {
    return planRefused(
      `${account.plan.name} includes ${limit} Search Console sync${limit === 1 ? "" : "s"} per day and they are used up. Syncs reset on a rolling 24-hour window.`,
    );
  }
  return null;
}
