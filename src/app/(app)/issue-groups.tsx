"use client";

import { useMemo, useState } from "react";
import { SEVERITY_ORDER, type Severity } from "@/lib/audit/types";
import { isHttpHref } from "@/lib/security/urls";

/**
 * The grouped findings on an audit report: filter, sort, accordion.
 *
 * ## Why this is one client component
 *
 * The audit page is a server component — it reads a crawl from the database and
 * ships HTML. Three controls need state: which severity to show, how to order
 * the groups, and which group is open. None of that survives a server render,
 * because it is the *reader's* state, not the report's.
 *
 * So the interactivity is pulled into the smallest component that owns it and
 * receives the grouped rows as props. The page above stays on the server and
 * ships no JavaScript; the ~1KB this adds buys the whole control surface.
 *
 * ## Why the accordion is `<details>`
 *
 * The obvious implementation is a div with a click handler and `aria-expanded`.
 * It is also the one with four ways to get it wrong: you have to add the
 * keyboard binding yourself, the hidden panel has to be made inert or it stays
 * in the tab order, Escape and focus return are on you, and none of it exists
 * if the JavaScript fails to load.
 *
 * `<details>` gets all of that from the platform in one element: it is
 * keyboard-operable, announced as expanded/collapsed, removed from the tree
 * when closed, and it works with JavaScript disabled. The cost is that the
 * panel cannot animate its height, which is a fair trade for the panel always
 * working.
 *
 * ## Filtering, not hiding
 *
 * The count of what is currently shown is a live region, because otherwise a
 * filter that produces no rows looks identical to a broken page. "0 of 61
 * shown" is a complete sentence; an empty card is a shrug.
 */

export interface RuleGroup {
  ruleCode: string;
  /** How many pages this rule failed on. */
  count: number;
  /** Most severe instance — the one that decides the group's sort position. */
  severity: Severity;
  message: string;
  detail: Record<string, unknown> | null;
  /** Distinct URLs affected, de-duplicated by the caller. */
  pages: string[];
}

type SortKey = "severity" | "count" | "rule";

const SORTS: { key: SortKey; label: string }[] = [
  { key: "severity", label: "Worst first" },
  { key: "count", label: "Most pages" },
  { key: "rule", label: "Rule A–Z" },
];

function Detail({ detail }: { detail: Record<string, unknown> | null }) {
  if (!detail) return null;
  const entries = Object.entries(detail).filter(
    ([, value]) => value !== undefined && value !== null && value !== "",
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

export function IssueGroups({ groups, totalIssues }: { groups: RuleGroup[]; totalIssues: number }) {
  const [severity, setSeverity] = useState<Severity | "ALL">("ALL");
  const [sort, setSort] = useState<SortKey>("severity");

  const present = useMemo(
    () => SEVERITY_ORDER.filter((s) => groups.some((g) => g.severity === s)),
    [groups],
  );

  const shown = useMemo(() => {
    const filtered = severity === "ALL" ? groups : groups.filter((g) => g.severity === severity);
    const ordered = [...filtered];
    ordered.sort((a, b) => {
      if (sort === "count") {
        return b.count - a.count || a.ruleCode.localeCompare(b.ruleCode);
      }
      if (sort === "rule") {
        return a.ruleCode.localeCompare(b.ruleCode);
      }
      return (
        SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity) ||
        b.count - a.count ||
        a.ruleCode.localeCompare(b.ruleCode)
      );
    });
    return ordered;
  }, [groups, severity, sort]);

  if (groups.length === 0) {
    return (
      <div className="card">
        <h3>What to fix, in order</h3>
        <div className="empty-state">
          <span className="empty-state-icon" aria-hidden="true">
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
              focusable="false"
            >
              <path d="M4.5 12.5l5 5L19.5 7" />
            </svg>
          </span>
          <p className="empty-state-title">No issues found</p>
          <p>Nothing to fix. The pages we crawled passed every check we run.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="card">
      <div className="audit-toolbar">
        <div className="audit-toolbar-head">
          <h3>What to fix, in order</h3>

          {/* The live region is here rather than on the grid below so it
              announces the *control* result, not the whole re-render. */}
          <p className="audit-count" role="status">
            {shown.length === groups.length
              ? `${groups.length} rule${groups.length === 1 ? "" : "s"} · ${totalIssues} findings`
              : `${shown.length} of ${groups.length} rules shown`}
          </p>
        </div>

        <div className="audit-controls">
          <div
            className="sev-filter"
            role="group"
            aria-label="Filter findings by severity"
          >
            <button
              type="button"
              className={`sev-filter-btn${severity === "ALL" ? " is-active" : ""}`}
              aria-pressed={severity === "ALL"}
              onClick={() => setSeverity("ALL")}
            >
              All
              <span className="sev-filter-n">{groups.length}</span>
            </button>

            {present.map((s) => {
              const n = groups.filter((g) => g.severity === s).length;
              const active = severity === s;
              return (
                <button
                  key={s}
                  type="button"
                  className={`sev-filter-btn${active ? " is-active" : ""}`}
                  aria-pressed={active}
                  onClick={() => setSeverity(active ? "ALL" : s)}
                >
                  {/* The dot is redundant with the word for anyone who can see
                      it, but it is what makes a row of five buttons scannable
                      at a glance — it is `aria-hidden` so it never doubles the
                      announcement. */}
                  <span className={`sev-dot sev-${s}`} aria-hidden="true" />
                  {s.toLowerCase()}
                  <span className="sev-filter-n">{n}</span>
                </button>
              );
            })}
          </div>

          <div className="audit-sort">
            <label className="field-label" htmlFor="audit-sort">
              Sort
            </label>
            <select
              id="audit-sort"
              className="audit-select"
              value={sort}
              onChange={(e) => setSort(e.target.value as SortKey)}
            >
              {SORTS.map((option) => (
                <option key={option.key} value={option.key}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {shown.length === 0 ? (
        // Only reachable when a severity filter is on and matches nothing,
        // which means the filter is working and the answer is genuinely "none".
        <p className="empty">No {severity.toLowerCase()} findings in this audit.</p>
      ) : (
        <div className="issue-groups">
          {shown.map((group) => (
            <details className="issue-group" key={group.ruleCode}>
              <summary className="issue-group-head">
                <span className={`sev-tag sev-${group.severity}`}>{group.severity}</span>

                <span className="issue-group-message">{group.message}</span>

                <span className="issue-group-count">
                  {group.count} page{group.count === 1 ? "" : "s"}
                </span>

                <span className="issue-group-rule">{group.ruleCode}</span>

                {/* The chevron is decoration on top of the native disclosure
                    indicator, which is itself hidden — one visible affordance,
                    not two competing ones. */}
                <svg
                  className="issue-group-chev"
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                  focusable="false"
                >
                  <path d="M5.5 9.5 12 16l6.5-6.5" />
                </svg>
              </summary>

              <div className="issue-group-body">
                <Detail detail={group.detail} />

                {group.pages.length > 0 ? (
                  <div className="issue-pages">
                    <p className="queries-label">
                      {group.pages.length === 1
                        ? "1 page affected"
                        : `${group.pages.length} page${
                            group.pages.length === 1 ? "" : "s"
                          } affected`}
                    </p>
                    <ul className="issue-page-list">
                      {group.pages
                        .slice(0, 8)
                        .filter((page) => isHttpHref(page))
                        .map((page) => (
                          <li key={page}>
                            <a href={page} target="_blank" rel="noopener noreferrer">
                              {page.replace(/^https?:\/\//, "").replace(/\/$/, "")}
                            </a>
                          </li>
                        ))}
                    </ul>
                    {group.pages.length > 8 ? (
                      <p className="small muted">
                        and {group.pages.length - 8} more
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </details>
          ))}
        </div>
      )}
    </div>
  );
}
