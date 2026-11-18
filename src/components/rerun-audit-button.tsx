"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Spinner } from "@/components/spinner";
import { Icon } from "@/components/icon";
import {
  PROCESS_DETAIL_HEADER,
  PROCESS_KIND_HEADER,
  PROCESS_LABEL_HEADER,
} from "@/lib/ui/process-store";

/**
 * Rerun an audit for a site the account already owns.
 *
 * Sends only the site id; the API reads the stored origin, so a rerun cannot be
 * pointed at a domain the button was not attached to. The crawl runs inside the
 * request, which makes the button's busy state the truthful one: when it
 * finishes, the refreshed page is showing the new run.
 *
 * Shared between the site workspace and the all-sites table so the behaviour —
 * and the failure message — cannot drift between the two places.
 */
export function RerunAuditButton({
  siteId,
  className = "button button-ghost",
}: {
  siteId: string;
  className?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function rerun() {
    if (busy) return;
    setBusy(true);
    setError(null);

    try {
      const response = await fetch("/api/audits", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          [PROCESS_LABEL_HEADER]: "Rerunning audit",
          [PROCESS_KIND_HEADER]: "audit",
          [PROCESS_DETAIL_HEADER]: "saved page budget",
        },
        body: JSON.stringify({ siteId }),
      });
      const body = (await response.json().catch(() => null)) as
        | { error?: string }
        | null;

      if (!response.ok) {
        setError(body?.error ?? "The audit could not be started.");
        return;
      }

      // The row on the dashboard and the workspace below both render from the
      // server, so a refresh shows the new score without a full reload.
      router.refresh();
    } catch {
      setError("Could not reach the server.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="rerun-audit">
      <button
        type="button"
        className={className}
        onClick={rerun}
        disabled={busy}
        aria-describedby={error ? `rerun-error-${siteId}` : undefined}
      >
        {busy ? (
          <>
            <Spinner /> Auditing…
          </>
        ) : (
          <>
            <Icon name="refresh" size={16} /> Rerun audit
          </>
        )}
      </button>
      {error ? (
        <span className="form-error small rerun-error" id={`rerun-error-${siteId}`} role="alert">
          {error}
        </span>
      ) : null}
    </span>
  );
}
