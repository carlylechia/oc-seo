import { NextResponse } from "next/server";
import { loadReport } from "@/lib/audit/service";

export const dynamic = "force-dynamic";

/** Fetch a stored report for the results view. */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;

  const run = await loadReport(id);
  if (!run) {
    return NextResponse.json({ error: "Audit not found" }, { status: 404 });
  }

  return NextResponse.json({
    id: run.id,
    origin: run.site.origin,
    status: run.status,
    score: run.score,
    summary: run.summary,
    pagesCrawled: run.pagesCrawled,
    pagesFailed: run.pagesFailed,
    createdAt: run.createdAt,
    issues: run.issues.map((issue) => ({
      id: issue.id,
      ruleCode: issue.ruleCode,
      severity: issue.severity,
      message: issue.message,
      detail: issue.detail,
      pageUrl: issue.page?.url ?? null,
    })),
  });
}