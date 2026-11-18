import { notFound } from "next/navigation";
import { loadReport } from "@/lib/audit/service";
import { scoreBand } from "@/lib/audit/scoring";
import { SEVERITY_ORDER, type Severity } from "@/lib/audit/types";
import {
  IssueList,
  ScoreCard,
  SeveritySummary,
  type ReportIssue,
} from "@/app/(app)/report-parts";
import { IssueGroups, type RuleGroup } from "@/app/(app)/issue-groups";
import { ReportActions } from "@/app/(app)/sites/[id]/report-actions";
import { CopyToLlmButton } from "@/components/copy-to-llm-button";
import { AuditRunControls } from "@/components/audit-run-controls";
import { buildLlmPrompt } from "@/lib/audit/llm-prompt";
import { AuditPending } from "./audit-pending";

export const dynamic = "force-dynamic";

/**
 * Audit results.
 *
 * ## The inline styles this page used to carry
 *
 * Six `style={{}}` props — a bottom margin here, a `cursor: pointer` there —
 * were the tell that this page had been dressed by hand rather than built from
 * the system. They are gone, replaced with classes, for two reasons that are
 * really one reason: inline styles cannot respond to a breakpoint, and they
 * cannot be changed from the place where the rest of the design lives.
 *
 * The `cursor: pointer` on a `<summary>` is the sharpest example. It existed to
 * signal "this is clickable", and it was *also* on every other disclosure on the
 * site — except the ones someone forgot. The default UA cursor for `<summary>`
 * is already `pointer` in every current browser, so the prop was simultaneously
 * redundant and inconsistently applied.
 *
 * ## Grouping, then filtering
 *
 * Findings are grouped by rule first — forty identical failures across forty
 * pages is one thing to do, not forty — and the group carries every distinct
 * URL it hit, so opening it shows the actual pages rather than one example and
 * a promise that the rest are similar.
 */
export default async function AuditResultsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const run = await loadReport(id);
  if (!run) notFound();

  if (run.status === "FAILED") {
    return (
      <div className="card">
        <h2 className="tone-bad">Audit failed</h2>
        <p className="empty">{run.error ?? "The crawl did not complete."}</p>
      </div>
    );
  }

  if (run.status === "PENDING" || run.status === "RUNNING") {
    return (
      <AuditPending
        status={run.status}
        startedAt={run.startedAt ? run.startedAt.toISOString() : null}
      />
    );
  }

  const issues: ReportIssue[] = run.issues.map((issue) => ({
    id: issue.id,
    ruleCode: issue.ruleCode,
    severity: issue.severity as Severity,
    message: issue.message,
    detail: (issue.detail ?? null) as Record<string, unknown> | null,
    pageUrl: issue.page?.url ?? null,
  }));

  const band = scoreBand(run.score ?? 0);

  // Group by rule code so a repeated issue reads as one actionable item
  // rather than forty identical lines.
  const byRule = new Map<string, ReportIssue[]>();
  for (const issue of issues) {
    const list = byRule.get(issue.ruleCode) ?? [];
    list.push(issue);
    byRule.set(issue.ruleCode, list);
  }

  const grouped: RuleGroup[] = [];
  for (const [ruleCode, list] of byRule) {
    const example = list.reduce((worst, current) =>
      SEVERITY_ORDER.indexOf(current.severity) < SEVERITY_ORDER.indexOf(worst.severity)
        ? current
        : worst,
    );

    // Every distinct URL, de-duplicated and in a stable order. A rule that
    // failed on one page twice is still one page.
    const pages = [...new Set(list.map((issue) => issue.pageUrl).filter((u): u is string => !!u))];

    grouped.push({
      ruleCode,
      count: list.length,
      severity: example.severity,
      message: example.message,
      detail: example.detail,
      pages,
    });
  }

  const llmPrompt = buildLlmPrompt({
    origin: run.site.origin,
    score: run.score,
    summary: run.summary,
    crawl: {
      id: run.id,
      startedAt: run.startedAt,
      pagesCrawled: run.pagesCrawled,
      pagesFailed: run.pagesFailed,
      pageLimit: run.site.pageLimit,
    },
    // Every stored finding, with the page it belongs to and the evidence the
    // rule recorded. The brief is only as good as this list: grouping it first
    // would throw away the per-URL values an agent needs to implement the fix.
    findings: run.issues.map((issue) => ({
      ruleCode: issue.ruleCode,
      severity: issue.severity,
      message: issue.message,
      detail: (issue.detail ?? null) as Record<string, unknown> | null,
      relatedUrl: issue.relatedUrl,
      pageUrl: issue.page?.url ?? null,
    })),
    pages: run.pages.map((page) => ({
      url: page.url,
      statusCode: page.statusCode,
      title: page.title,
      metaDescription: page.metaDescription,
      canonicalUrl: page.canonicalUrl,
      wordCount: page.wordCount,
      headings: (page.headings ?? null) as Array<{ level: number; text: string }> | null,
      isIndexable: page.isIndexable,
      inboundInternalLinks: page.inboundInternalLinks,
      structuredTypes: page.structuredTypes,
      jsonLdValid: page.jsonLdValid,
    })),
  });

  return (
    <>
      <div className="page-head">
        <p className="section-label">Technical audit</p>
        <h2>Audit of {new URL(run.site.origin).hostname}</h2>
        <p className="progress-note">{run.summary}</p>
        <div className="workspace-actions">
          <AuditRunControls
            siteId={run.siteId}
            origin={run.site.origin}
            pageLimit={run.site.pageLimit}
            onComplete="new-run"
          />
          <ReportActions siteId={run.siteId} crawlRunId={run.id} />
          <CopyToLlmButton prompt={llmPrompt} />
        </div>
      </div>

      <ScoreCard
        score={run.score}
        pagesCrawled={run.pagesCrawled}
        pagesFailed={run.pagesFailed}
        origin={run.site.origin}
      />

      <div className="page-head-scope">
        <SeveritySummary issues={issues} />
      </div>

      <IssueGroups groups={grouped} totalIssues={issues.length} />

      {issues.length > 0 ? (
        <details className="all-findings">
          <summary className="all-findings-summary">
            Show all {issues.length} individual finding
            {issues.length === 1 ? "" : "s"}
          </summary>
          <div className="all-findings-body">
            <IssueList issues={issues} />
          </div>
        </details>
      ) : null}

      <p className="progress-note">
        Score band: <span className={`tone-${band.tone}`}>{band.label}</span>. This
        measures technical and on-page factors only. Ranking also depends on
        content quality, competition, and links, which we cannot verify from the
        page source.
      </p>
    </>
  );
}
