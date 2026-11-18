"use client";

import { useEffect, useRef, useState } from "react";
import {
  beginProcess,
  describeRequest,
  useActiveProcesses,
  type ActiveProcess,
} from "@/lib/ui/process-store";
import { Icon, type IconName } from "@/components/icon";

/**
 * Two visible answers to "is anything happening?".
 *
 * 1. A thin bar across the top of the viewport, above the top bar, that moves
 *    while any API request is in flight.
 * 2. A small dock in the bottom-right that names the work ("Auditing
 *    example.com"), counts the seconds and settles to a check when it ends.
 *
 * The bar alone was too easy to miss during a crawl: three pixels at the very
 * top of a page whose focal point is a button halfway down. The dock is the
 * part that says *what* is running, which is the question someone waiting for
 * a 50-page audit actually has. Neither blocks the page: an audit can take
 * minutes and the workspace stays usable while it runs.
 *
 * The fetch wrapper is installed once in the root layout, so every call site is
 * covered without threading a loading flag through it.
 */
export function GlobalLoader() {
  const processes = useActiveProcesses();
  const pending = processes.length;

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.fetch !== "function") return;

    const original = window.fetch.bind(window);

    window.fetch = async (...args: Parameters<typeof fetch>) => {
      const described = describeRequest(args[0], args[1]);
      const end = described ? beginProcess(described) : null;
      try {
        return await original(...args);
      } finally {
        end?.();
      }
    };

    return () => {
      window.fetch = original;
    };
  }, []);

  // The dock reads better with a settled finish: show "Done" for a moment
  // instead of vanishing the frame the response lands.
  const [finished, setFinished] = useState<ActiveProcess | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const lastSeen = useRef<ActiveProcess | null>(null);

  if (processes.length > 0) {
    lastSeen.current = processes[processes.length - 1] ?? null;
  }

  useEffect(() => {
    if (processes.length > 0) {
      setFinished(null);
      return;
    }
    const last = lastSeen.current;
    if (!last) return;
    setFinished(last);
    const timer = window.setTimeout(() => setFinished(null), 1500);
    return () => window.clearTimeout(timer);
  }, [processes]);

  useEffect(() => {
    if (pending === 0) return;
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [pending]);

  const visible = processes.length > 0 ? processes : finished ? [finished] : [];

  return (
    <>
      {pending > 0 ? (
        <div
          className="global-loader"
          role="progressbar"
          aria-label={processes[0]?.label ?? "Loading"}
          aria-busy="true"
        >
          <span className="global-loader-bar" />
          <span className="global-loader-glow" aria-hidden="true" />
        </div>
      ) : null}

      <ProcessDock processes={visible} now={now} live={pending > 0} />
    </>
  );
}

const TONE_ICON: Record<string, IconName> = {
  audit: "crawl",
  crawl: "globe",
  sync: "connect",
  report: "brief",
  strategy: "sparkle",
  save: "check",
  auth: "lock",
  general: "clock",
};

function elapsed(from: number, to: number): string {
  const seconds = Math.max(0, Math.floor((to - from) / 1000));
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, "0")}`;
}

function ProcessDock({
  processes,
  now,
  live,
}: {
  processes: ActiveProcess[];
  now: number;
  live: boolean;
}) {
  if (processes.length === 0) return null;

  const [first, ...rest] = processes;
  if (!first) return null;

  return (
    <div
      className={`process-dock${live ? "" : " is-done"}`}
      role="status"
      aria-live="polite"
    >
      <span className={`process-orbit tone-${first.tone}`} aria-hidden="true">
        <span className="process-orbit-ring" />
        <span className="process-orbit-ring is-outer" />
        <Icon name={TONE_ICON[first.tone] ?? "clock"} size={15} />
      </span>

      <span className="process-copy">
        <span className="process-label">
          {live ? first.label : "Done"}
          {rest.length > 0 ? (
            <span className="process-more"> +{rest.length}</span>
          ) : null}
        </span>
        <span className="process-meta">
          {live ? (
            <>
              <span className="process-timer">{elapsed(first.startedAt, now)}</span>
              {first.detail ? <span className="process-detail">{first.detail}</span> : null}
            </>
          ) : (
            <span className="process-detail">request complete</span>
          )}
        </span>
      </span>

      <span className="process-sheen" aria-hidden="true" />
    </div>
  );
}
