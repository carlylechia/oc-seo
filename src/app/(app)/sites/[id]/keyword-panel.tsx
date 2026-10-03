import Link from "next/link";
import type { KeywordOpportunity } from "@/lib/intel/keywords";

/**
 * Keyword opportunities panel.
 *
 * Two visual treatments, because the two sources are not equally trustworthy and
 * presenting them identically would misrepresent that:
 *
 * - `GSC` entries carry measurements and show positions and impressions.
 * - `CRAWL` entries are hypotheses read from the site's own copy. They show no
 *   numbers at all, because there are none — a dash where a measurement would
 *   go is more honest than a blank or a zero.
 */

const ACTION_LABEL: Record<KeywordOpportunity["action"], string> = {
  HELD_QUERY: "Held query",
  PUSH_TO_PAGE_1: "Almost there",
  WIN_CLICKS_BACK: "Winning clicks back",
  NEW_CONTENT: "No data — decide",
  HOLD: "Healthy",
};

const ACTION_TONE: Record<KeywordOpportunity["action"], string> = {
  HELD_QUERY: "tone-warn",
  PUSH_TO_PAGE_1: "tone-bad",
  WIN_CLICKS_BACK: "tone-warn",
  NEW_CONTENT: "muted",
  HOLD: "tone-good",
};

/** Unmeasured phrases shown before the panel says how many it left out. */
const MAX_HYPOTHESES = 20;

const ACTION_EXPLAINER: Record<KeywordOpportunity["action"], string> = {
  HELD_QUERY: "Ranks on page 1, earns no clicks. A title and description problem.",
  PUSH_TO_PAGE_1: "Positions 6–20. Close enough that a focused push gets it onto page 1.",
  WIN_CLICKS_BACK: "Clicks, but far fewer than its position should produce.",
  NEW_CONTENT: "From your own copy, not from Search Console. A hypothesis, not a measurement.",
  HOLD: "Ranking and earning its clicks. Nothing to fix.",
};

export function KeywordPanel({
  siteId,
  opportunities,
  note,
  meta,
}: {
  siteId: string;
  opportunities: KeywordOpportunity[];
  note: string | null;
  meta: { pagesConsidered: number; queriesConsidered: number; rowsUsed: number };
}) {
  /**
   * Measured data first, then a capped tail of unmeasured hypotheses.
   *
   * A site with 25 pages yields 60-70 crawl topics, and paging through that many
   * unverified phrases teaches nobody anything — it buries the handful of
   * measured, actionable queries at the top. Measured rows are never capped, so
   * hiding a hypothesis cannot lose a real finding, and the count of what was
   * left out is stated rather than silently dropped.
   */
  const measured = opportunities.filter((k) => k.source === "GSC");
  const hypotheses = opportunities.filter((k) => k.source !== "GSC");
  const shown = [...measured, ...hypotheses.slice(0, MAX_HYPOTHESES)];
  const hidden = hypotheses.length - Math.min(hypotheses.length, MAX_HYPOTHESES);

  return (
    <section className="keywords panel-section" id="keywords">
      <h3 className="section-title">Keywords</h3>

      {note ? (
        <div className="card">
          <p className="muted">{note}</p>
        </div>
      ) : (
        <p className="muted small section-note">
          Ranked the same way as everything else: by clicks recoverable per hour
          of work.{" "}
          {meta.queriesConsidered > 0
            ? `${meta.queriesConsidered.toLocaleString("en-GB")} queries from Search Console across ${meta.pagesConsidered.toLocaleString("en-GB")} crawled pages.`
            : `${meta.pagesConsidered.toLocaleString("en-GB")} crawled pages.`}{" "}
          There is no search-volume database behind this — Google does not publish
          one for free — so no monthly volume is shown.
        </p>
      )}

      {opportunities.length === 0 ? null : (
        <div className="keyword-list">
          {shown.map((keyword) => (
            <article key={`${keyword.source}-${keyword.phrase}`} className="card keyword">
              <header className="keyword-head">
                <div>
                  <h4 className="keyword-phrase">{keyword.phrase}</h4>
                  <span className={`keyword-action ${ACTION_TONE[keyword.action]}`}>
                    {ACTION_LABEL[keyword.action]}
                  </span>
                </div>
                <span className="keyword-score mono">{Math.round(keyword.score)}</span>
              </header>

              {/* Attribute the volume figure inline, so a number is never anonymous. */}
              {keyword.volumeProvider ? (
                <p className="keyword-volume-note">
                  Search volume from {keyword.volumeProvider}. Google&apos;s own
                  figure, refreshed monthly.
                </p>
              ) : null}

              {keyword.source === "SUGGEST" ? (
                <p className="keyword-suggest-note">
                  From Google autocomplete. A suggestion, not evidence.
                </p>
              ) : null}

              <p className="keyword-rationale">{keyword.rationale}</p>

              {/* Two branches, two element types, and the distinction is not
                  cosmetic: a `<dl>` may contain only `dt`, `dd` and `div`
                  wrappers, so the "no measurements" sentence cannot live
                  inside one. It used to — the page rendered a `<p>` as a
                  direct child of a description list, which is invalid HTML and
                  fails axe's `definition-list` rule. The parser tolerates it
                  and the tree looks fine to the eye, so nothing broke
                  visibly; the accessibility tree is where it showed up. */}
              {keyword.source === "GSC" || keyword.volume !== null ? (
                <dl className="keyword-stats">
                  <>
                    <div>
                      <dt>Impressions</dt>
                      <dd>
                        {keyword.source === "GSC"
                          ? keyword.impressions.toLocaleString("en-GB")
                          : "—"}
                      </dd>
                    </div>
                    <div>
                      <dt>Clicks</dt>
                      <dd>
                        {keyword.source === "GSC"
                          ? keyword.clicks.toLocaleString("en-GB")
                          : "—"}
                      </dd>
                    </div>
                    <div>
                      <dt>Position</dt>
                      <dd>{keyword.position?.toFixed(1) ?? "—"}</dd>
                    </div>
                    <div>
                      <dt>Recoverable</dt>
                      <dd>
                        {keyword.estimatedMonthlyClicks === null
                          ? "—"
                          : `${keyword.estimatedMonthlyClicks.toLocaleString("en-GB")}/mo`}
                      </dd>
                    </div>
                    {/* Search volume, only when a paid provider has supplied a
                        figure. Null means nobody has measured it — which renders
                        as a dash, never as zero. */}
                    <div className="keyword-stat-wide">
                      <dt>Monthly searches</dt>
                      <dd>
                        {keyword.volume === null ? (
                          <span className="muted">not measured</span>
                        ) : (
                          keyword.volume.toLocaleString("en-GB")
                        )}
                      </dd>
                    </div>
                    {keyword.competition !== null ? (
                      <div className="keyword-stat-wide">
                        <dt>Paid competition</dt>
                        <dd>{keyword.competition} / 100</dd>
                      </div>
                    ) : null}
                  </>
                </dl>
              ) : (
                <p className="keyword-no-data">
                  No measurements. This phrase does not appear in your Search
                  Console data, so there is nothing to rank it against.
                </p>
              )}

              <p className="keyword-do">
                <strong>Do this:</strong> {keyword.action_}
              </p>

              <details className="keyword-basis">
                <summary>How this was calculated</summary>
                <p>{keyword.basis}</p>
                <p className="small muted">
                  {ACTION_EXPLAINER[keyword.action]}
                </p>
              </details>

              {keyword.pages.length > 0 ? (
                <p className="small muted keyword-pages">
                  {keyword.pages.length === 1 ? "Page:" : "Pages:"}{" "}
                  {keyword.pages.slice(0, 3).map((page, index) => (
                    <span key={page}>
                      {index > 0 ? ", " : ""}
                      {/* The engine returns URLs rather than site ids because it
                          is a pure function over crawl data. Every link on this
                          panel points at the site it is rendered inside. */}
                      <Link href={`/sites/${siteId}`}>{pageLabel(page)}</Link>
                    </span>
                  ))}
                  {keyword.pages.length > 3 ? ` +${keyword.pages.length - 3} more` : null}
                </p>
              ) : null}
            </article>
          ))}
        </div>
      )}

      {hidden > 0 ? (
        <p className="small muted keyword-overflow">
          {hidden} further unverified phrase{hidden === 1 ? "" : "s"} not
          shown. All measured queries are listed above — these had no Search
          Console data behind them at all.
        </p>
      ) : null}
    </section>
  );
}

/** Keep the path readable without dumping a full URL into the link text. */
function pageLabel(url: string): string {
  try {
    return new URL(url).pathname.replace(/\/$/, "") || "/";
  } catch {
    return url;
  }
}
