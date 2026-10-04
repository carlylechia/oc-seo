import type { ContentBrief, BriefReason } from "@/lib/intel/briefs";

/**
 * Content briefs.
 *
 * The panel states up front what this is not, because a client who expected an
 * article writer and gets a brief will think the product is broken. Saying so is
 * both honest and the more persuasive framing: the editorial judgement is the
 * part that stays with the human.
 */

const REASON: Record<BriefReason, { label: string; blurb: string }> = {
  UNDER_PERFORMING: {
    label: "Ranking, not earning clicks",
    blurb:
      "You already get impressions for this and take none of them. The demand is proven; the page is the problem.",
  },
  COMPETITOR_GAP: {
    label: "A competitor covers this",
    blurb:
      "They have a page on it and you have none. Coverage, not demand — check the volume before you commit.",
  },
  UNCLAIMED_TOPIC: {
    label: "You mention it, nobody finds it",
    blurb:
      "Your own copy refers to it but no page owns it. Usually a page exists and is just unclear about its subject.",
  },
};

export function BriefPanel({
  briefs,
  note,
}: {
  briefs: ContentBrief[];
  note: string | null;
}) {
  return (
    <section className="briefs panel-section" id="briefs">
      <h3 className="section-title">Content briefs</h3>

      <div className="card notice-card brief-disclaimer">
        <p>
          <strong>These are briefs, not articles.</strong> We will not write
          pages for you. Google penalises content produced at volume for ranking
          rather than for readers, and a brief with the evidence attached is the
          part that genuinely needs a person.
        </p>
      </div>

      {note ? (
        <div className="card">
          <p className="muted">{note}</p>
        </div>
      ) : briefs.length === 0 ? null : (
        <p className="muted small section-note">
          {briefs.length} brief{briefs.length === 1 ? "" : "s"}, strongest first.
          Each one names the query, the evidence for it, and what we do not know.
        </p>
      )}

      <div className="brief-list">
        {briefs.map((brief, index) => (
          <article key={`${brief.reason}-${brief.targetPhrase}`} className="card brief">
            <div className="brief-head">
              <div>
                <span className="brief-reason">{REASON[brief.reason].label}</span>
                <h4 className="brief-target">{brief.targetPhrase}</h4>
              </div>
              <span className="keyword-score mono">{Math.round(brief.priority)}</span>
            </div>

            <p className="brief-why muted small">{REASON[brief.reason].blurb}</p>
            <p className="brief-angle">{brief.angle}</p>

            <div className="brief-detail">
              <h5 className="brief-label">What it must cover</h5>
              <ul>
                {brief.mustCover.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>

            {brief.internalLinks.length > 0 ? (
              <p className="small muted brief-links">
                Mentions:{" "}
                {brief.internalLinks.map((url) => (
                  <span key={url}>{new URL(url).pathname} </span>
                ))}
              </p>
            ) : null}

            <details className="keyword-basis brief-basis">
              <summary>The evidence, and the limits</summary>
              <p>{brief.basis}</p>
              <ul className="brief-limits">
                {brief.limits.map((limit) => (
                  <li key={limit}>{limit}</li>
                ))}
              </ul>
              <p className="small muted">
                Brief {index + 1} of {briefs.length}.
              </p>
            </details>
          </article>
        ))}
      </div>
    </section>
  );
}
