import { requireApiUser } from "@/lib/auth/api-guard";
import { loadOwnedSite, getAccountSummary } from "@/lib/auth/session";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { syncSite, needsReauthentication } from "@/lib/gsc/service";
import { findOpportunities } from "@/lib/intel/opportunities";
import { toSafeErrorMessage } from "@/lib/security/errors";
import { checkDailySyncQuota, trialExpiredResponse } from "@/lib/security/plan-gate";
import { checkRateLimit, rateLimited } from "@/lib/security/rate-limit";
import { securityEvent } from "@/lib/security/events";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const BodySchema = z.object({
  siteId: z.string().min(1),
  days: z.number().int().min(7).max(400).optional(),
});

/**
 * Pull fresh Search Console data for a site.
 *
 * Recomputes opportunities in the same request so the UI can show the result
 * immediately rather than needing a second round trip.
 */
export async function POST(request: Request) {
  // Was unauthenticated: any caller could trigger a sync against any site's
  // Search Console connection, spending that tenant's Google quota.
  const user = await requireApiUser();
  if (user instanceof NextResponse) return user;

  // Each sync spends the tenant's Google quota and writes thousands of rows.
  // Authenticated is not unlimited: throttle per user and site together so
  // one script cannot spin every property it can see.
  const body: unknown = await request.json().catch(() => null);
  const parsed = BodySchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      { error: "siteId is required", details: parsed.error.flatten().fieldErrors },
      { status: 400 },
    );
  }

  const syncLimit = await checkRateLimit({
    name: "sync:usersite",
    scope: `${user.userId}:${parsed.data.siteId}`,
    max: 30,
    windowMs: 3_600_000,
  });
  if (!syncLimit.allowed) {
    securityEvent("rate_limited", { route: "sync", bucket: "sync:usersite" }, "warn");
    return rateLimited(syncLimit.resetMs);
  }

  const { siteId, days } = parsed.data;

  const owned = await loadOwnedSite<{ id: string }>(siteId, { id: true });
  if (!owned) {
    return NextResponse.json({ error: "Unknown site" }, { status: 404 });
  }

  // Plan quota: syncs per rolling 24 hours, counted across all owned sites.
  // Google quota and tens of thousands of rows per sync make this the
  // tightest operational limit in the product.
  const account = await getAccountSummary();
  if (!account) {
    return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  }
  if (account.trial.state === "expired") {
    securityEvent("plan_denied", { route: "sync", reason: "trial-expired" });
    return trialExpiredResponse(account.trial.expiry);
  }
  const quota = await checkDailySyncQuota(account);
  if (quota) {
    securityEvent("plan_denied", { route: "sync", reason: "sync-quota" });
    return quota;
  }

  const connection = await prisma.propertyAccess.findUnique({
    where: { siteId },
    select: { id: true },
  });
  if (!connection) {
    return NextResponse.json(
      { error: "This site is not connected to Search Console." },
      { status: 409 },
    );
  }

  try {
    const result = await syncSite(siteId, { days });
    const opportunities = findOpportunities(result.opportunities);

    return NextResponse.json({
      rows: result.rows,
      opportunities: opportunities.slice(0, 25),
      opportunityCount: opportunities.length,
    });
  } catch (error) {
    console.error("Sync failed:", error instanceof Error ? error.message : error);
    const message = toSafeErrorMessage(error, "Sync failed");
    const requiresReconnect = needsReauthentication(error);

    // 401 rather than 502: the request was fine, our credential is not. The
    // client shows a "Reconnect" affordance instead of a retry button, because
    // retrying a revoked grant never succeeds.
    //
    // No separate error row is written here — syncSite already records the
    // failure on the account or the site, whichever owns the problem.
    return NextResponse.json(
      { error: message, requiresReconnect },
      { status: requiresReconnect ? 401 : 502 },
    );
  }
}
