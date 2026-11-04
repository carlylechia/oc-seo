import type { StoredReport } from "@/lib/intel/report-schema";
import { isHttpHref } from "@/lib/security/urls";

/**
 * Renders a stored AI strategy report.
 *
 * The declined and data-gap sections are given equal visual weight to the
 * recommendations. A report that only says what to do is a content farm
 * generator; the refusal to recommend things is what makes the rest credible.
 */
export function StrategyReport({ report }: { report: StoredReport }) {
  return (
    <section className="strategy-report panel-section" id="strategy">
      <div className="card">
        <div className="gsc-head">
          <h3>Strategy plan</h3>
          <span className="badge badge-muted">
            {report.createdAt.toLocaleDateString()}
            {report.model ? ` · ${report.model}` : ""}
          </span>
        </div>

        <p className="summary">{report.summary}</p>
        <p className="small muted">
          Generated from {report.opportunityCount} prioritised opportunities. Read
          the ranking below as the evidence behind this plan.
        </p>
      </div>

      {report.briefs.length > 0 ? (
        <div className="card">
          <h3>Recommended order of work</h3>
          <ol className="briefs">
            {report.briefs.map((brief, index) => (
              <li className="brief" key={`${brief.headline}-${index}`}>
                <div className="brief-head">
                  <span className="brief-index">{index + 1}</span>
                  <div>
                    <h4>{brief.headline}</h4>
                    <div className="brief-meta">
                      <span
                        className={`badge ${
                          brief.effort === "QUICK_WIN"
                            ? "badge-good"
                            : brief.effort === "MODERATE"
                              ? "badge-warn"
                              : "badge-muted"
                        }`}
                      >
                        {brief.effort.replace("_", " ").toLowerCase()}
                      </span>
                      <span
                        className="confidence"
                        title="How confident we are this will help, given the evidence we have"
                      >
                        {brief.confidence}% confidence
                      </span>
                    </div>
                  </div>
                </div>

                <p className="brief-change">{brief.change}</p>
                <p className="small muted">{brief.impact}</p>

                {brief.urls.length > 0 ? (
                  <div className="pages">
                    {brief.urls
                      .filter((url) => isHttpHref(url))
                      .map((url) => (
                        <a
                          key={url}
                          href={url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="page-link"
                        >
                          {url.replace(/^https?:\/\//, "").replace(/\/$/, "")}
                        </a>
                      ))}
                  </div>
                ) : null}

                {brief.assumptions.length > 0 ? (
                  <details className="basis">
                    <summary>What this assumes</summary>
                    <ul>
                      {brief.assumptions.map((assumption) => (
                        <li key={assumption}>{assumption}</li>
                      ))}
                    </ul>
                  </details>
                ) : null}
              </li>
            ))}
          </ol>
        </div>
      ) : null}

      {report.declined.length > 0 ? (
        <div className="card declined">
          <h3>What we are not recommending</h3>
          <p className="small muted">
            Advice that is common but not supported by this site&apos;s data, or
            not worth doing yet.
          </p>
          <ul className="declined-list">
            {report.declined.map((item, index) => (
              <li key={`${item.recommendation}-${index}`}>
                <span className="declined-mark" aria-hidden="true">
                  ✗
                </span>
                <div>
                  <strong>{item.recommendation}</strong>
                  <p className="small muted">{item.reason}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {report.dataGaps.length > 0 ? (
        <div className="card gaps">
          <h3>What would make this analysis sharper</h3>
          <ul className="gap-list">
            {report.dataGaps.map((gap) => (
              <li key={gap}>{gap}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
