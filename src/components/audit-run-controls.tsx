"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/icon";
import { Spinner } from "@/components/spinner";
import {
  PROCESS_DETAIL_HEADER,
  PROCESS_KIND_HEADER,
  PROCESS_LABEL_HEADER,
} from "@/lib/ui/process-store";

/**
 * Rerun an audit with an explicit page budget.
 *
 * ## Why the count is here, next to the button
 *
 * The budget used to be chosen once, on the dashboard, and every rerun from a
 * site ignored it and crawled a fixed 25 pages. That is not a rerun of what the
 * person asked for; it is a rerun of the default. A crawl budget is a property
 * of the site — a 400-page store wants 200 every time, a five-page brochure
 * wants 5 — so it belongs beside the action that uses it and it is remembered
 * by the server for the next one.
 *
 * The value travels with the request as an explicit `maxPages`, and the site's
 * stored limit is what renders here on load. Changing the number and running is
 * the whole interaction; there is no separate "save settings" step to forget.
 */

const PAGE_OPTIONS = [5, 10, 25, 50, 100, 200, 500];

function hostOf(origin: string): string {
  try {
    return new URL(origin).hostname;
  } catch {
    return origin;
  }
}

export function AuditRunControls({
  siteId,
  origin,
  pageLimit,
  /** `new-run` lands on the fresh report; `refresh` re-renders the workspace. */
  onComplete = "refresh",
  className = "audit-run-controls",
  label = "Rerun audit",
}: {
  siteId: string;
  origin: string;
  pageLimit: number;
  onComplete?: "refresh" | "new-run";
  className?: string;
  label?: string;
}) {
  const router = useRouter();
  const [pages, setPages] = useState(pageLimit);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const options = PAGE_OPTIONS.includes(pages)
    ? PAGE_OPTIONS
    : [...PAGE_OPTIONS, pages].sort((a, b) => a - b);

  async function rerun() {
    if (busy) return;
    setBusy(true);
    setError(null);

    try {
      const response = await fetch("/api/audits", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          [PROCESS_LABEL_HEADER]: `Auditing ${hostOf(origin)}`,
          [PROCESS_KIND_HEADER]: "audit",
          [PROCESS_DETAIL_HEADER]: `up to ${pages} pages`,
        },
        body: JSON.stringify({ siteId, maxPages: pages }),
      });

      const body = (await response.json().catch(() => null)) as
        | { error?: string; crawlRunId?: string }
        | null;

      if (!response.ok) {
        setError(body?.error ?? "The audit could not be started.");
        return;
      }

      if (onComplete === "new-run" && body?.crawlRunId) {
        router.push(`/audits/${body.crawlRunId}`);
        return;
      }
      router.refresh();
    } catch {
      setError("Could not reach the server.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={className}>
      <div className="audit-run-row">
        <label className="audit-run-pages">
          <span className="audit-run-pages-label">Pages</span>
          <select
            value={pages}
            onChange={(event) => setPages(Number(event.target.value))}
            disabled={busy}
            aria-label="Pages to crawl for this audit"
          >
            {options.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </label>

        <button type="button" className="button button-ghost" onClick={rerun} disabled={busy}>
          {busy ? (
            <>
              <Spinner /> Auditing…
            </>
          ) : (
            <>
              <Icon name="refresh" size={16} /> {label}
            </>
          )}
        </button>
      </div>

      <p className="audit-run-hint">
        {busy
          ? `Crawling up to ${pages} pages. You can keep using the app while it runs.`
          : `Remembered for this site · last used ${pageLimit} page${pageLimit === 1 ? "" : "s"}`}
      </p>

      {error ? (
        <p className="form-error small" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
