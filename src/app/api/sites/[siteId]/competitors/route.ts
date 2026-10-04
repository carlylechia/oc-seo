import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { getSession, isOperator } from "@/lib/auth/session";
import { crawlAndCompareCompetitor } from "@/lib/intel/competitor-service";
import { checkRateLimit, rateLimited } from "@/lib/security/rate-limit";
import { securityEvent } from "@/lib/security/events";

/**
 * Competitor crawl and compare.
 *
 * `siteId` is a path parameter, so authorisation cannot be skipped by omitting
 * it: the owner check is against the path value, not a body the caller controls.
 */

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const BodySchema = z.object({
  url: z.string().min(1).max(2048),
});

export async function POST(
  request: Request,
  { params }: { params: Promise<{ siteId: string }> },
) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Sign in to compare competitors." }, { status: 401 });
  }

  const { siteId } = await params;

  // A competitor compare is a second full crawl (up to 60 pages). Throttled
  // per user like audits, for the same reason: authenticated crawl endpoints
  // are the most expensive thing a signed-in account can trigger.
  const compLimit = await checkRateLimit({
    name: "competitors:user",
    scope: session.user.id,
    max: 10,
    windowMs: 3_600_000,
  });
  if (!compLimit.allowed) {
    securityEvent("rate_limited", { route: "competitors", bucket: "competitors:user" }, "warn");
    return rateLimited(compLimit.resetMs);
  }

  // Same scope rule as everywhere else: a site id alone is not authority.
  const owned = await prisma.site.findFirst({
    where: (await isOperator()) ? { id: siteId } : { id: siteId, ownerId: session.user.id },
    select: { id: true },
  });
  if (!owned) {
    return NextResponse.json({ error: "No such site." }, { status: 404 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON" }, { status: 400 });
  }

  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Enter a competitor website address." }, { status: 400 });
  }

  const result = await crawlAndCompareCompetitor(siteId, parsed.data.url);

  if (!result.ok || !result.comparison) {
    return NextResponse.json({ error: result.error ?? "Comparison failed." }, { status: 400 });
  }

  return NextResponse.json({ comparison: result.comparison }, { status: 201 });
}

/** Previously added competitors, for re-running a comparison. */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ siteId: string }> },
) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Sign in." }, { status: 401 });

  const { siteId } = await params;
  const owned = await prisma.site.findFirst({
    where: (await isOperator()) ? { id: siteId } : { id: siteId, ownerId: session.user.id },
    select: { id: true },
  });
  if (!owned) return NextResponse.json({ error: "No such site." }, { status: 404 });

  const competitors = await prisma.competitor.findMany({
    where: { siteId },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      origin: true,
      name: true,
      createdAt: true,
      snapshots: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { score: true, pagesCrawled: true, createdAt: true },
      },
    },
  });

  return NextResponse.json({ competitors });
}
