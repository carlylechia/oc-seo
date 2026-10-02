"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function AuditForm() {
  const router = useRouter();
  const [url, setUrl] = useState("");
  const [maxPages, setMaxPages] = useState(25);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    if (!url.trim()) {
      setError("Enter a website address to audit.");
      return;
    }

    setRunning(true);

    try {
      const response = await fetch("/api/audits", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url: url.trim(), maxPages }),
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
      <input
        type="url"
        value={url}
        onChange={(event) => setUrl(event.target.value)}
        placeholder="https://techiadigital.com"
        aria-label="Website address"
        disabled={running}
        required
      />

      <select
        value={maxPages}
        onChange={(event) => setMaxPages(Number(event.target.value))}
        aria-label="Maximum pages to crawl"
        disabled={running}
      >
        <option value={5}>Up to 5 pages</option>
        <option value={10}>Up to 10 pages</option>
        <option value={25}>Up to 25 pages</option>
        <option value={50}>Up to 50 pages</option>
        <option value={100}>Up to 100 pages</option>
      </select>

      <button className="button" type="submit" disabled={running}>
        {running ? "Auditing…" : "Run audit"}
      </button>

      {error ? <p className="form-error">{error}</p> : null}
    </form>
  );
}