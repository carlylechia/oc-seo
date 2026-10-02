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
import { requireApiUser } from "@/lib/auth/api-guard";
import { loadOwnedSite } from "@/lib/auth/session";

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
    apiKeyConfigured: Boolean(process.env.OPENAI_API_KEY),
  });
}

/** Generate a new strategy report. */
export async function POST(request: Request) {
  const user = await requireApiUser();
  if (user instanceof NextResponse) return user;

  const body: unknown = await request.json().catch(() => null);
  const parsed = BodySchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json({ error: "siteId is required" }, { status: 400 });
  }

  if (!(await loadOwnedSite<{ id: string }>(parsed.data.siteId, { id: true }))) {
    return NextResponse.json({ error: "Unknown site" }, { status: 404 });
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

    const message = error instanceof Error ? error.message : "Generation failed";
    return NextResponse.json({ error: message }, { status: 502 });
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
