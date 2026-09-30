import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import {
  createStrategyReport,
  loadLatestReport,
  loadReportHistory,
  StrategyError,
} from "@/lib/intel/strategy-service";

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

  const [latest, history] = await Promise.all([
    loadLatestReport(siteId),
    loadReportHistory(siteId),
  ]);

  return NextResponse.json({
    report: latest,
    history,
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
      const status = error.kind === "NO_DATA" ? 409 : 503;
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
