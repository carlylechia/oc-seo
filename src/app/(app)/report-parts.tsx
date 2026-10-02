import { SEVERITY_ORDER, type Severity } from "@/lib/audit/types";
import { scoreBand } from "@/lib/audit/scoring";

export interface ReportIssue {
  id: string;
  ruleCode: string;
  severity: Severity;
  message: string;
  detail: Record<string, unknown> | null;
  pageUrl: string | null;
}

/** Big number plus a plain-language verdict. */
export function ScoreCard({
  score,
  pagesCrawled,
  pagesFailed,
  origin,
}: {
  score: number | null;
  pagesCrawled: number;
  pagesFailed: number;
  origin: string;
}) {
  const band = scoreBand(score ?? 0);

  return (
    <div className="card">
      <div className="score-row">
        <div>
          <div className={`score-figure tone-${band.tone}`}>{score ?? "—"}</div>
          <div className="score-band">{band.label} — out of 100</div>
        </div>

        <div style={{ flex: 1, minWidth: 220 }}>
          <p style={{ margin: "0 0 6px", fontSize: 15 }}>{origin}</p>
          <p className="progress-note" style={{ margin: 0 }}>
            {pagesCrawled} page{pagesCrawled === 1 ? "" : "s"} analysed
            {pagesFailed > 0 ? `, ${pagesFailed} could not be fetched` : ""}.
          </p>
        </div>
      </div>
    </div>
  );
}

/** Counts per severity, as pills. */
export function SeveritySummary({
  issues,
}: {
  issues: ReportIssue[];
}) {
  const counts = new Map<Severity, number>();
  for (const issue of issues) {
    counts.set(issue.severity, (counts.get(issue.severity) ?? 0) + 1);
  }

  const nonZero = SEVERITY_ORDER.filter((severity) => (counts.get(severity) ?? 0) > 0);

  if (nonZero.length === 0) {
    return (
      <div className="card">
        <h3>Findings</h3>
        <p className="empty">
          Nothing flagged. The pages we crawled passed every check we run.
        </p>
      </div>
    );
  }

  return (
    <div className="severity-summary">
      {nonZero.map((severity) => (
        <span className="sev-pill" key={severity}>
          <span className="sev-count">{counts.get(severity)}</span>
          {severity.toLowerCase()}
        </span>
      ))}
    </div>
  );
}

/** Render the evidence for a single finding. */
function IssueDetail({ detail }: { detail: Record<string, unknown> | null }) {
  if (!detail) return null;

  const entries = Object.entries(detail).filter(
    ([key, value]) => value !== undefined && value !== null && value !== "",
  );
  if (entries.length === 0) return null;

  return (
    <div className="issue-detail">
      {entries.map(([key, value]) => (
        <div key={key}>
          <span style={{ textTransform: "capitalize" }}>{key}: </span>
          <code>{String(value)}</code>
        </div>
      ))}
    </div>
  );
}

export function IssueList({ issues }: { issues: ReportIssue[] }) {
  if (issues.length === 0) {
    return null;
  }

  const sorted = [...issues].sort((a, b) => {
    const bySeverity = SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity);
    if (bySeverity !== 0) return bySeverity;
    return a.ruleCode.localeCompare(b.ruleCode);
  });

  return (
    <div className="card">
      <h3>Findings</h3>

      {sorted.map((issue) => (
        <div className="issue" key={issue.id}>
          <span className={`sev-dot sev-${issue.severity}`} aria-hidden="true" />

          <div className="issue-body">
            <div className="issue-message">{issue.message}</div>

            {issue.pageUrl ? (
              <div className="issue-meta">{issue.pageUrl}</div>
            ) : null}

            <IssueDetail detail={issue.detail} />

            <div className="rule-tag">{issue.ruleCode}</div>
          </div>
        </div>
      ))}
    </div>
  );
}