"use client";

import { useState } from "react";
import type { CompetitorComparison } from "@/lib/intel/competitors";
import { Spinner } from "@/components/spinner";
import { Icon } from "@/components/icon";
import { PROCESS_KIND_HEADER, PROCESS_LABEL_HEADER } from "@/lib/ui/process-store";

/**
 * Competitor comparison UI.
 *
 * Leads with the caveat, not the findings. The single most damaging thing this
 * panel could do is show a client a confident list of gaps without saying that
 * nobody here has checked whether anyone searches for those subjects — so the
 * limitation is stated where it cannot be skimmed past.
 */
export function CompetitorPanel({ siteId }: { siteId: string }) {
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CompetitorComparison | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    if (!url.trim()) {
      setError("Enter a competitor's domain.");
      return;
    }

    setBusy(true);
    try {
      const res = await fetch(`/api/sites/${siteId}/competitors`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          [PROCESS_LABEL_HEADER]: `Comparing ${url.trim()}`,
          [PROCESS_KIND_HEADER]: "crawl",
        },
        body: JSON.stringify({ url: url.trim() }),
      });
      const body = await res.json().catch(() => null);

      if (!res.ok) {
        setError(body?.error ?? "That comparison could not run.");
        return;
      }
      setResult(body.comparison);
    } catch {
      setError("Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="competitors panel-section" id="competitors">
      <h3 className="section-title">Competitors</h3>

      <form onSubmit={onSubmit} className="scan-form is-competitor">
        <div className="scan-row">
          <label className="field scan-url">
            <span className="field-label">Competitor website</span>
            <span className="domain-input">
              <span className="domain-prefix" aria-hidden="true">
                https://
              </span>
              <input
                type="text"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="competitor.com"
                required
                inputMode="url"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
              />
            </span>
          </label>
          <button type="submit" className="button scan-submit" disabled={busy}>
            {busy ? (
              <>
                <Spinner /> Crawling…
              </>
            ) : (
              <>
                <Icon name="search" size={16} /> Compare
              </>
            )}
          </button>
        </div>
        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : null}
        <p className="small muted scan-footnote">
          Crawls up to 60 pages with the same checks we use on your site, so the
          comparison is like-for-like. Enter the domain only — we add{" "}
          <code className="inline">https://</code>, and only secure sites are
          supported for now. Nothing is submitted or changed on their site — we
          only fetch pages, exactly as a visitor would.
        </p>
      </form>

      {result ? (
        <div className="comparison">
          <div className="card notice-card comparison-limits">
            <h4 className="aside-title">What this does and does not know</h4>
            <p>
              Both sites were crawled by the same code and scored by the same
              rules, so the technical comparison is fair. It compares{" "}
              <strong>what each site says it is about</strong> — nothing more.
            </p>
            <p>
              This does <strong>not</strong> know who ranks for anything. That needs
              search result data, which Google does not publish. Nor does it know
              whether anyone searches for the subjects below. Read it as coverage,
              not as demand.
            </p>
            {result.caveat ? (
              <p className="comparison-caveat">⚠ {result.caveat}</p>
            ) : null}
          </div>

          {result.comparisons.length === 0 ? (
            <div className="card">
              <p className="muted">
                Nothing stood out. On similar sites that is a reasonable result
                rather than a broken comparison.
              </p>
            </div>
          ) : (
            <div className="comparison-list">
              {result.comparisons.map((c, i) => (
                <article
                  key={`${c.kind}-${i}`}
                  className={`card comparison-card is-${c.severity}`}
                >
                  <h4 className="comparison-headline">{c.headline}</h4>
                  <p className="muted small">{c.detail}</p>
                  {c.subjects.length > 0 ? (
                    <ul className="comparison-subjects">
                      {c.subjects.map((s) => (
                        <li key={s}>{s}</li>
                      ))}
                    </ul>
                  ) : null}
                </article>
              ))}
            </div>
          )}

          <p className="small muted comparison-foot">
            Compared against {result.competitor}. Subject matching allows for
            word endings, so &ldquo;implants&rdquo; and &ldquo;implant cost&rdquo;
            are treated as the same subject.
          </p>
        </div>
      ) : null}
    </section>
  );
}
