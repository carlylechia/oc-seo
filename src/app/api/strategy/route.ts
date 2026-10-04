import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import {
  createStrategyReport,
  loadLatestReport,
  loadReportHistory,
  loadConsentState,
  StrategyError,
} from "@/lib/intel/strategy-service";
import { AI_CONSENT_DISCLOSURE } from "@/lib/intel/consent";
import { toSafeErrorMessage } from "@/lib/security/errors";
import { requireApiUser } from "@/lib/auth/api-guard";
import { loadOwnedSite, getAccountSummary } from "@/lib/auth/session";
import { checkRateLimit, rateLimited } from "@/lib/security/rate-limit";
import { securityEvent } from "@/lib/security/events";
import {
  checkMonthlyAiQuota,
  trialExpiredResponse,
} from "@/lib/security/plan-gate";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const BodySchema = z.object({
  siteId: z.string().min(1),
  businessContext: z.string().max(2000).optional(),
});

/**
 * Read the latest report, or generate one with POST.
 *
 * Was unauthenticated and unscoped. This route returns the AI strategy report —
 * keyword opportunities, CTR gaps, competitor analysis — which is derived from a
 * client's commercial Search Console data. `POST` additionally spends OpenAI
 * tokens, and `DELETE` destroys another tenant's report. All three now require a
 * session and an owned site.
 */
export async function GET(request: Request) {
  const user = await requireApiUser();
  if (user instanceof NextResponse) return user;

  const url = new URL(request.url);
  const siteId = url.searchParams.get("siteId");

  if (!siteId) {
    return NextResponse.json({ error: "siteId is required" }, { status: 400 });
  }

  if (!(await loadOwnedSite<{ id: string }>(siteId, { id: true }))) {
    return NextResponse.json({ error: "Unknown site" }, { status: 404 });
  }

  const [latest, history, consent] = await Promise.all([
    loadLatestReport(siteId),
    loadReportHistory(siteId),
    loadConsentState(siteId),
  ]);

  return NextResponse.json({
    report: latest,
    history,
    consent,
    disclosure: AI_CONSENT_DISCLOSURE,
  });
}

/** Generate a new strategy report. */
export async function POST(request: Request) {
  const user = await requireApiUser();
  if (user instanceof NextResponse) return user;

  // An AI report costs real tokens on every call, and nothing about the
  // button prevents a double-click from becoming two reports. Per-user
  // throttle here; per-month plan quota inside `createStrategyReport`.
  const aiLimit = await checkRateLimit({
    name: "strategy:user",
    scope: user.userId,
    max: 10,
    windowMs: 3_600_000,
  });
  if (!aiLimit.allowed) {
    securityEvent("rate_limited", { route: "strategy", bucket: "strategy:user" }, "warn");
    return rateLimited(aiLimit.resetMs);
  }

  const body: unknown = await request.json().catch(() => null);
  const parsed = BodySchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json({ error: "siteId is required" }, { status: 400 });
  }

  if (!(await loadOwnedSite<{ id: string }>(parsed.data.siteId, { id: true }))) {
    return NextResponse.json({ error: "Unknown site" }, { status: 404 });
  }

  // Plan quota, checked before a single token is spent: the monthly AI
  // allowance is per account across all sites, counted from stored reports.
  const account = await getAccountSummary();
  if (!account) {
    return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  }
  if (account.trial.state === "expired") {
    securityEvent("plan_denied", { route: "strategy", reason: "trial-expired" });
    return trialExpiredResponse(account.trial.expiry);
  }
  const quota = await checkMonthlyAiQuota(account);
  if (quota) {
    securityEvent("plan_denied", { route: "strategy", reason: "ai-quota" });
    return quota;
  }

  try {
    const { id, report } = await createStrategyReport({
      siteId: parsed.data.siteId,
      businessContext: parsed.data.businessContext,
    });

    return NextResponse.json({ id, report }, { status: 201 });
  } catch (error) {
    if (error instanceof StrategyError) {
      // Consent failures are a 403: the request is well-formed but we are not
      // permitted to process the data it implies. Distinct from NO_DATA (409)
      // so the UI can show the disclosure rather than a generic error.
      const status =
        error.kind === "NO_CONSENT" || error.kind === "CONSENT_STALE"
          ? 403
          : error.kind === "NO_DATA"
            ? 409
            : 503;

      return NextResponse.json(
        { error: error.message, kind: error.kind },
        { status },
      );
    }

    console.error("Strategy generation failed:", error instanceof Error ? error.message : error);
    return NextResponse.json(
      { error: toSafeErrorMessage(error, "Generation failed") },
      { status: 502 },
    );
  }
}

export async function DELETE(request: Request) {
  const user = await requireApiUser();
  if (user instanceof NextResponse) return user;

  const url = new URL(request.url);
  const siteId = url.searchParams.get("siteId");

  if (!siteId) {
    return NextResponse.json({ error: "siteId is required" }, { status: 400 });
  }

  // Was unscoped: any caller could delete any site's generated reports.
  if (!(await loadOwnedSite<{ id: string }>(siteId, { id: true }))) {
    return NextResponse.json({ error: "Unknown site" }, { status: 404 });
  }

  const { count } = await prisma.strategyReport.deleteMany({ where: { siteId } });

  return NextResponse.json({ deleted: count });
}
