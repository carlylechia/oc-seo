"use client";

import { useSyncExternalStore } from "react";

/**
 * A tiny registry of work in flight.
 *
 * ## Why a store rather than props
 *
 * A crawl, a Search Console sync and a report email can all be running at once,
 * started from buttons that live in different trees. Threading a loading boolean
 * through each of them would mean three copies of the same state and a fourth
 * place to forget. `GlobalLoader` patches `window.fetch` once, registers every
 * request here, and every component that wants to speak about work in progress
 * subscribes to the same list.
 *
 * ## Why the label is inferred from the URL (with an override)
 *
 * The request URL already contains the verb — `/api/audits` is an audit,
 * `/api/gsc/sync` is a sync — so most call sites need no changes to get a
 * truthful label. Where the URL is not enough (which site is being audited, how
 * many pages), the caller attaches a short header and that wins. The label is
 * for the person watching the dock, not for the server, so it never travels in
 * a query string where it would be logged as data.
 */

export type ProcessTone =
  | "audit"
  | "crawl"
  | "sync"
  | "report"
  | "strategy"
  | "save"
  | "auth"
  | "general";

export interface ActiveProcess {
  id: string;
  /** Short, human, present tense: "Auditing example.com". */
  label: string;
  /** Optional second line, e.g. the page budget. */
  detail?: string;
  tone: ProcessTone;
  startedAt: number;
}

const EMPTY: ActiveProcess[] = [];

let current: ActiveProcess[] = EMPTY;
let sequence = 0;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Register a process. The returned function ends it, and is idempotent. */
export function beginProcess(input: {
  label: string;
  detail?: string;
  tone?: ProcessTone;
}): () => void {
  const id = `p${++sequence}`;
  current = [
    ...current,
    {
      id,
      label: input.label,
      detail: input.detail,
      tone: input.tone ?? "general",
      startedAt: Date.now(),
    },
  ];
  emit();

  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    current = current.filter((process) => process.id !== id);
    emit();
  };
}

export function useActiveProcesses(): ActiveProcess[] {
  return useSyncExternalStore(subscribe, () => current, () => EMPTY);
}

/** Header names a caller may set to name its own work. */
export const PROCESS_LABEL_HEADER = "x-oc-process";
export const PROCESS_KIND_HEADER = "x-oc-kind";
export const PROCESS_DETAIL_HEADER = "x-oc-detail";

const ROUTES: Array<{
  test: RegExp;
  label: string;
  detail?: string;
  tone: ProcessTone;
}> = [
  { test: /^\/api\/audits$/, label: "Running audit", tone: "audit" },
  { test: /^\/api\/leads$/, label: "Running free scan", tone: "audit" },
  { test: /^\/api\/strategy$/, label: "Generating strategy plan", tone: "strategy" },
  { test: /^\/api\/gsc\/sync$/, label: "Syncing Search Console", tone: "sync" },
  { test: /^\/api\/gsc\/properties$/, label: "Checking Search Console access", tone: "sync" },
  { test: /^\/api\/gsc\/disconnect$/, label: "Disconnecting Search Console", tone: "sync" },
  { test: /^\/api\/sites\/[^/]+\/report\/send$/, label: "Sending report", tone: "report" },
  { test: /^\/api\/sites\/[^/]+\/competitors$/, label: "Crawling competitors", tone: "crawl" },
  { test: /^\/api\/sites\/[^/]+$/, label: "Updating site", tone: "save" },
  { test: /^\/api\/consent$/, label: "Saving consent", tone: "save" },
  { test: /^\/api\/upgrade-request$/, label: "Sending upgrade request", tone: "save" },
  { test: /^\/api\/claim$/, label: "Claiming your scan", tone: "auth" },
  { test: /^\/api\/auth\//, label: "Signing you in", tone: "auth" },
  { test: /^\/api\/admin\//, label: "Applying change", tone: "save" },
];

/** Turn a fetch call into a label, or null when the request is not worth a dock. */
export function describeRequest(
  input: RequestInfo | URL,
  init?: RequestInit,
): { label: string; detail?: string; tone: ProcessTone } | null {
  const raw =
    typeof input === "string"
      ? input
      : input instanceof URL
        ? input.href
        : input.url;

  let path = raw;
  try {
    const base =
      typeof window !== "undefined" ? window.location.origin : "http://localhost";
    path = new URL(raw, base).pathname;
  } catch {
    return null;
  }

  // Next's own RSC/prefetch traffic is not "work in progress" from the user's
  // point of view; route transitions have their own skeletons. Only API calls
  // get the dock, which is also what keeps it from flashing on every hover.
  if (!path.startsWith("/api/")) return null;

  const headers = (() => {
    try {
      return new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    } catch {
      return new Headers();
    }
  })();

  const customLabel = headers.get(PROCESS_LABEL_HEADER);
  const customDetail = headers.get(PROCESS_DETAIL_HEADER);
  const customKind = headers.get(PROCESS_KIND_HEADER) as ProcessTone | null;

  const match = ROUTES.find((route) => route.test.test(path));
  const label = customLabel ?? match?.label ?? "Working";
  return {
    label,
    detail: customDetail ?? match?.detail,
    tone: customKind ?? match?.tone ?? "general",
  };
}
