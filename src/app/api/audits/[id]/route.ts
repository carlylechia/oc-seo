import { NextResponse } from "next/server";
import { loadReport } from "@/lib/audit/service";
import { prisma } from "@/lib/db";
import { apiUserId, ownsSite } from "@/lib/auth/api-guard";

export const dynamic = "force-dynamic";

/** Fetch a stored report for the results view. */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  // Was unauthenticated: any caller who learned a crawl id got its full findings.
  const userId = await apiUserId();
  if (!userId) {
    return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  }

  const { id } = await context.params;

  const run = await loadReport(id);
  if (!run) {
    return NextResponse.json({ error: "Audit not found" }, { status: 404 });
  }

  // Authorisation is on the *parent site*, not the crawl. A crawl belongs to a
  // site; the site belongs to an account. An unowned site (an anonymous free
  // scan) is readable by its holder only, and is served by the tokenised
  // `/scan/[id]` page instead — this JSON route is the authenticated view.
  const parent = await prisma.crawlRun.findUnique({
    where: { id },
    select: { site: { select: { id: true, ownerId: true } } },
  });
  if (!parent) {
    return NextResponse.json({ error: "Audit not found" }, { status: 404 });
  }

  const owned =
    parent.site.ownerId === userId || (await ownsSite(parent.site.id, userId));
  if (!owned) {
    return NextResponse.json({ error: "Audit not found" }, { status: 404 });
  }

  // Issues are capped: a 200-page audit can produce thousands, and an
  // unbounded JSON array is both a slow response and a memory spike on both
  // ends. The page itself renders the full set server-side; this endpoint is
  // a data feed, and feeds get pages. `truncated` says so honestly rather
  // than silently dropping the tail.
  const MAX_ISSUES = 2000;
  const issues = run.issues.slice(0, MAX_ISSUES);

  return NextResponse.json({
    id: run.id,
    origin: run.site.origin,
    status: run.status,
    score: run.score,
    summary: run.summary,
    pagesCrawled: run.pagesCrawled,
    pagesFailed: run.pagesFailed,
    createdAt: run.createdAt,
    truncated: run.issues.length > issues.length,
    totalIssues: run.issues.length,
    issues: issues.map((issue) => ({
      id: issue.id,
      ruleCode: issue.ruleCode,
      severity: issue.severity,
      message: issue.message,
      detail: issue.detail,
      pageUrl: issue.page?.url ?? null,
    })),
  });
}