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

export const dynamic = "force-dynamic";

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
      <div className="card">
        <h2>Audit in progress</h2>
        <p className="empty">
          This crawl is still running. Refresh this page in a moment.
        </p>
      </div>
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
  interface RuleGroup {
    ruleCode: string;
    count: number;
    /** The most severe instance, used as the representative example. */
    example: ReportIssue;
  }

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
    grouped.push({ ruleCode, count: list.length, example });
  }

  grouped.sort(
    (a, b) =>
      SEVERITY_ORDER.indexOf(a.example.severity) - SEVERITY_ORDER.indexOf(b.example.severity) ||
      b.count - a.count,
  );

  return (
    <>
      <div style={{ marginBottom: 18 }}>
        <h2 style={{ margin: "0 0 4px" }}>
          Audit of {new URL(run.site.origin).hostname}
        </h2>
        <p className="progress-note" style={{ margin: 0 }}>
          {run.summary}
        </p>
      </div>

      <ScoreCard
        score={run.score}
        pagesCrawled={run.pagesCrawled}
        pagesFailed={run.pagesFailed}
        origin={run.site.origin}
      />

      <div style={{ marginBottom: 20 }}>
        <SeveritySummary issues={issues} />
      </div>

      <div className="card">
        <h3>What to fix, in order</h3>

        {grouped.length === 0 ? (
          <p className="empty">No issues found.</p>
        ) : (
          grouped.map((group) => (
            <div className="issue" key={group.ruleCode}>
              <span className={`sev-dot sev-${group.example.severity}`} aria-hidden="true" />

              <div className="issue-body">
                <div className="issue-message">
                  {group.example.message}
                  {group.count > 1 ? (
                    <span style={{ color: "var(--muted)" }}> ({group.count} pages)</span>
                  ) : null}
                </div>

                {group.example.pageUrl ? (
                  <div className="issue-meta">{group.example.pageUrl}</div>
                ) : null}

                <div className="rule-tag">{group.ruleCode}</div>
              </div>
            </div>
          ))
        )}
      </div>

      <details>
        <summary style={{ cursor: "pointer", padding: "10px 0", color: "var(--muted)" }}>
          Show all {issues.length} individual findings
        </summary>
        <div style={{ marginTop: 12 }}>
          <IssueList issues={issues} />
        </div>
      </details>

      <p className="progress-note">
        Score band: <span className={`tone-${band.tone}`}>{band.label}</span>. This
        measures technical and on-page factors only. Ranking also depends on
        content quality, competition, and links, which we cannot verify from the
        page source.
      </p>
    </>
  );
}