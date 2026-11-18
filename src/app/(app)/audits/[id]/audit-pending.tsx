"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

/**
 * The view of a crawl that is still running.
 *
 * Opening an audit URL while its crawl is in flight used to show a sentence
 * asking the reader to refresh. This replaces that with the same radar language
 * as the process dock and refreshes the route itself every four seconds, so the
 * report appears without anyone reloading. The elapsed clock is computed from
 * the crawl's `startedAt`, not from mount, so a page opened late tells the
 * truth about how long the audit has actually been running.
 */
export function AuditPending({
  startedAt,
  status,
}: {
  startedAt: string | null;
  status: string;
}) {
  const router = useRouter();
  const started = startedAt ? new Date(startedAt).getTime() : Date.now();
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const clock = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(clock);
  }, []);

  useEffect(() => {
    const poll = window.setInterval(() => router.refresh(), 4000);
    return () => window.clearInterval(poll);
  }, [router]);

  const seconds = Math.max(0, Math.floor((now - started) / 1000));
  const elapsed = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

  return (
    <div className="card audit-pending" role="status" aria-live="polite">
      <span className="audit-radar" aria-hidden="true">
        <span className="audit-radar-grid" />
        <span className="audit-radar-sweep" />
        <span className="audit-radar-blip" />
      </span>

      <div className="audit-pending-copy">
        <p className="section-label">
          {status === "PENDING" ? "Queued" : "Crawl running"}
        </p>
        <h2>Audit in progress</h2>
        <p className="muted">
          Fetching pages, reading their metadata and scoring the findings. This
          view refreshes itself — you can leave it open or come back later.
        </p>
        <p className="audit-pending-meta">
          <span className="process-timer">{elapsed}</span> elapsed
          <span className="audit-pending-dot" aria-hidden="true" />
          refreshing every 4s
        </p>
      </div>
    </div>
  );
}
