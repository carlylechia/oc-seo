"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Spinner } from "@/components/spinner";
import { Icon } from "@/components/icon";
import {
  PROCESS_DETAIL_HEADER,
  PROCESS_KIND_HEADER,
  PROCESS_LABEL_HEADER,
} from "@/lib/ui/process-store";

/** Where the last chosen page budget is remembered between visits. */
const PAGES_KEY = "oc-seo:audit-pages";
const PAGE_OPTIONS = [5, 10, 25, 50, 100, 200, 500];

function readStoredPages(): number | null {
  try {
    const raw = window.localStorage.getItem(PAGES_KEY);
    if (!raw) return null;
    const value = Number(raw);
    return Number.isInteger(value) && value > 0 && value <= 500 ? value : null;
  } catch {
    return null;
  }
}

export function AuditForm() {
  const router = useRouter();
  // A bare domain. The `https://` prefix is shown beside the field, so nobody
  // has to type a scheme to audit their own site.
  const [domain, setDomain] = useState("");
  // The last budget this browser used, not a hard-coded 25. Read in an effect
  // rather than in the initial state so server and client render the same
  // markup before hydration.
  const [maxPages, setMaxPages] = useState(50);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    const stored = readStoredPages();
    if (stored) setMaxPages(stored);
  }, []);

  function choosePages(value: number) {
    setMaxPages(value);
    try {
      window.localStorage.setItem(PAGES_KEY, String(value));
    } catch {
      // A blocked storage area is not a reason to stop the audit.
    }
  }

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    if (!domain.trim()) {
      setError("Enter a domain to audit.");
      return;
    }

    setRunning(true);

    try {
      const response = await fetch("/api/audits", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          [PROCESS_LABEL_HEADER]: `Auditing ${domain.trim()}`,
          [PROCESS_KIND_HEADER]: "audit",
          [PROCESS_DETAIL_HEADER]: `up to ${maxPages} pages`,
        },
        body: JSON.stringify({ url: domain.trim(), maxPages }),
      });

      const data = await response.json();

      if (!response.ok) {
        setError(data.error ?? "The audit could not be started.");
        setRunning(false);
        return;
      }

      // Land on the combined workspace rather than the raw audit: the technical
      // findings are one half of the picture, and the GSC connect panel lives
      // there. The audit is still reachable from that page.
      router.push(data.siteId ? `/sites/${data.siteId}` : `/audits/${data.crawlRunId}`);
    } catch {
      setError("Could not reach the server. Is the app running?");
      setRunning(false);
    }
  }

  return (
    <form className="audit-form" onSubmit={onSubmit}>
      <div className="domain-input audit-domain">
        <span className="domain-prefix" aria-hidden="true">
          https://
        </span>
        <input
          type="text"
          value={domain}
          onChange={(event) => setDomain(event.target.value)}
          placeholder="techiadigital.com"
          aria-label="Website domain"
          autoComplete="url"
          inputMode="url"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          disabled={running}
          required
        />
      </div>

      <select
        value={maxPages}
        onChange={(event) => choosePages(Number(event.target.value))}
        aria-label="Maximum pages to crawl"
        disabled={running}
      >
        {PAGE_OPTIONS.map((option) => (
          <option key={option} value={option}>
            Up to {option} pages
          </option>
        ))}
      </select>

      <button className="button" type="submit" disabled={running}>
        {running ? (
          <>
            <Spinner /> Auditing…
          </>
        ) : (
          <>
            <Icon name="radar" size={17} /> Run audit
          </>
        )}
      </button>

      <p className="form-hint audit-domain-note">
        Enter the domain only — we add <code className="inline">https://</code>.
        Only secure sites are supported for now. Your page count is remembered.
      </p>

      {error ? <p className="form-error">{error}</p> : null}
    </form>
  );
}
