import { SEVERITY_ORDER, type Severity } from "@/lib/audit/types";
import { scoreBand } from "@/lib/audit/scoring";
import { ScoreRing } from "@/components/score-ring";

export interface ReportIssue {
  id: string;
  ruleCode: string;
  severity: Severity;
  message: string;
  detail: Record<string, unknown> | null;
  pageUrl: string | null;
}

/**
 * Big number plus a plain-language verdict.
 *
 * ## Why the score is a ring and not just a number
 *
 * It was just a number in brand blue, and a number on its own has no scale: 71
 * out of what? The ring gives the figure a denominator you can see in the same
 * glance — roughly three-quarters round — which is what the reader is actually
 * trying to work out before they read the band label underneath.
 *
 * The number stays printed in the middle. The ring is `aria-hidden` because it
 * says the same thing the digits already say, and a screen-reader user hearing
 * "71" twice is worse than hearing it once. Colour alone never carries the
 * score either: `.tone-*` shifts the ring, the band text names the band, and
 * the digits are the actual value — so it survives greyscale printing, which is
 * how a client report usually ends up being read.
 */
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
        <ScoreRing score={score} tone={band.tone} />

        {/* flex: 1 rather than an inline style, so the block still collapses
            on a narrow screen where the ring stacks above it. */}
        <div className="score-summary">
          <p className="score-band">{band.label} — out of 100</p>
          <p className="score-origin">{origin}</p>
          <p className="progress-note">
            {pagesCrawled} page{pagesCrawled === 1 ? "" : "s"} analysed
            {pagesFailed > 0 ? `, ${pagesFailed} could not be fetched` : ""}.
          </p>
        </div>
      </div>
    </div>
  );
}

/**
 * Counts per severity — as a stacked bar first, pills second.
 *
 * The bar is the pictorial reading: the reader sees at a glance whether the
 * site's problems are mostly critical or mostly cosmetic, without adding five
 * numbers. The pills stay because they carry the exact counts, and the bar
 * itself is `aria-hidden` — the pills already say everything the bar does, and
 * a screen reader reading five proportions in a row would be noise.
 *
 * Each segment's width is its share of the total and grows in on mount. Under
 * reduced motion the CSS stops the animation; the widths are inline either way,
 * so the picture is identical.
 */
export function SeveritySummary({ issues }: { issues: ReportIssue[] }) {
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

  const total = nonZero.reduce((sum, severity) => sum + (counts.get(severity) ?? 0), 0);

  return (
    <div className="severity-summary">
      <span className="sev-bar" aria-hidden="true">
        {nonZero.map((severity, index) => (
          <span
            key={severity}
            className={`sev-seg sev-${severity}`}
            style={{
              width: `${((counts.get(severity) ?? 0) / total) * 100}%`,
              animationDelay: `${index * 90}ms`,
            }}
          />
        ))}
      </span>
      {nonZero.map((severity) => (
        <span className="sev-pill" key={severity}>
          <span className={`sev-dot sev-${severity}`} aria-hidden="true" />
          <span className="sev-count">{counts.get(severity)}</span>
          {severity.toLowerCase()}
        </span>
      ))}
    </div>
  );
}

/**
 * Evidence for a single finding.
 *
 * `capitalize` is a class, not an inline style: the detail keys arrive from the
 * rule definitions in lowercase (`title`, `canonical`), and half a dozen
 * one-off `style` props in a component tree are how a codebase ends up with
 * three ways to do the same thing and no way to change it in one place.
 */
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
          <span className="issue-detail-key">{key}: </span>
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
            {/* The severity as a tag as well as a dot: the dot is 8px and
                grey-scale-blind readers cannot distinguish six hues at that
                size, while the word always reads. */}
            <div className="issue-message">
              <span className={`sev-tag sev-${issue.severity}`}>{issue.severity}</span>
              {issue.message}
            </div>

            {issue.pageUrl ? <div className="issue-meta">{issue.pageUrl}</div> : null}

            <IssueDetail detail={issue.detail} />

            <div className="rule-tag">{issue.ruleCode}</div>
          </div>
        </div>
      ))}
    </div>
  );
}
