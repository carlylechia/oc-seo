import { requireApiUser } from "@/lib/auth/api-guard";
import { loadOwnedSite } from "@/lib/auth/session";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { syncSite, needsReauthentication } from "@/lib/gsc/service";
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
  // Was unauthenticated: any caller could trigger a sync against any site's
  // Search Console connection, spending that tenant's Google quota.
  const user = await requireApiUser();
  if (user instanceof NextResponse) return user;

  const body: unknown = await request.json().catch(() => null);
  const parsed = BodySchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      { error: "siteId is required", details: parsed.error.flatten().fieldErrors },
      { status: 400 },
    );
  }

  const { siteId, days } = parsed.data;

  const owned = await loadOwnedSite<{ id: string }>(siteId, { id: true });
  if (!owned) {
    return NextResponse.json({ error: "Unknown site" }, { status: 404 });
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
    const message = error instanceof Error ? error.message : "Sync failed";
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
