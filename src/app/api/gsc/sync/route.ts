import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { syncSite } from "@/lib/gsc/service";
import { findOpportunities } from "@/lib/intel/opportunities";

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
  const body: unknown = await request.json().catch(() => null);
  const parsed = BodySchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      { error: "siteId is required", details: parsed.error.flatten().fieldErrors },
      { status: 400 },
    );
  }

  const { siteId, days } = parsed.data;

  const connection = await prisma.gscConnection.findUnique({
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
    const message = error instanceof Error ? error.message : "Sync failed";

    // Record the failure so the UI can show it instead of silently going stale.
    await prisma.gscConnection.update({
      where: { siteId },
      data: { lastError: message.slice(0, 500) },
    });

    return NextResponse.json({ error: message }, { status: 502 });
  }
}