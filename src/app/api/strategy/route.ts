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

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const BodySchema = z.object({
  siteId: z.string().min(1),
  businessContext: z.string().max(2000).optional(),
});

/** Read the latest report, or generate one with POST. */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const siteId = url.searchParams.get("siteId");

  if (!siteId) {
    return NextResponse.json({ error: "siteId is required" }, { status: 400 });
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
  const body: unknown = await request.json().catch(() => null);
  const parsed = BodySchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json({ error: "siteId is required" }, { status: 400 });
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
  const url = new URL(request.url);
  const siteId = url.searchParams.get("siteId");

  if (!siteId) {
    return NextResponse.json({ error: "siteId is required" }, { status: 400 });
  }

  const { count } = await prisma.strategyReport.deleteMany({ where: { siteId } });

  return NextResponse.json({ deleted: count });
}
