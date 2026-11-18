"use client";

import { useState } from "react";
import { Spinner } from "@/components/spinner";
import { Icon } from "@/components/icon";
import { PROCESS_KIND_HEADER, PROCESS_LABEL_HEADER } from "@/lib/ui/process-store";

/**
 * Download and email controls for the complete site report.
 *
 * ## Why the download is a plain link
 *
 * It is a GET that returns a document. A button that fetches a blob and then
 * synthesises a click would be more code, more failure modes and worse for
 * keyboard users, for no benefit. The `download` attribute gives the file a
 * name; the route sets `Content-Disposition` too, so it still works where the
 * attribute is ignored.
 *
 * ## Why the email form is disclosed rather than always visible
 *
 * Sending a client report is a deliberate act with a real recipient. Keeping the
 * address field behind a click means nobody sends to a stale address by
 * accident, and the workspace is not permanently half-filled with a form.
 */
export function ReportActions({
  siteId,
  crawlRunId,
}: {
  siteId: string;
  crawlRunId?: string;
}) {
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);

  const query = crawlRunId ? `?crawlRunId=${encodeURIComponent(crawlRunId)}` : "";
  const downloadHref = `/api/sites/${siteId}/report/pdf${query}`;

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setSent(null);

    if (!to.trim()) {
      setError("Enter the client's email address.");
      return;
    }

    setBusy(true);
    try {
      const response = await fetch(`/api/sites/${siteId}/report/send`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          [PROCESS_LABEL_HEADER]: "Sending report",
          [PROCESS_KIND_HEADER]: "report",
        },
        body: JSON.stringify({
          to: to.trim(),
          note: note.trim() || undefined,
          crawlRunId,
        }),
      });

      const body = await response.json().catch(() => null);
      if (!response.ok || !body?.ok) {
        setError(
          body?.reason ??
            body?.error ??
            "The report could not be sent. You can still download the PDF.",
        );
        return;
      }

      setSent(`Sent to ${to.trim()}.`);
      setNote("");
    } catch {
      setError("Something went wrong. Download the PDF and send it manually.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="report-actions">
      <div className="report-actions-row">
        <a className="button button-ghost" href={downloadHref} download>
          <Icon name="download" size={16} /> Download PDF
        </a>
        <button
          type="button"
          className="button button-ghost"
          aria-expanded={open}
          onClick={() => {
            setOpen((value) => !value);
            setError(null);
          }}
        >
          <Icon name={open ? "close" : "mail"} size={16} />
          {open ? "Close" : "Email to client"}
        </button>
      </div>

      {open ? (
        <form className="report-email-form" onSubmit={onSubmit}>
          <label className="field">
            <span className="field-label">Client email</span>
            <input
              type="email"
              value={to}
              onChange={(event) => setTo(event.target.value)}
              placeholder="client@example.com"
              autoComplete="email"
              required
            />
          </label>

          <label className="field">
            <span className="field-label">Message (optional)</span>
            <textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              rows={3}
              maxLength={2000}
              placeholder="A short note to appear above the report."
            />
          </label>

          <div className="report-email-foot">
            <button type="submit" className="button" disabled={busy}>
              {busy ? (
                <>
                  <Spinner /> Sending…
                </>
              ) : (
                <>
                  <Icon name="mail" size={16} /> Send report with PDF
                </>
              )}
            </button>
            <p className="small muted">
              The complete report is attached as a PDF. The recipient does not
              need an account.
            </p>
          </div>

          <p className="form-hint" aria-live="polite">
            {sent ?? ""}
          </p>
          {error ? (
            <p className="form-error" role="alert">
              {error}
            </p>
          ) : null}
        </form>
      ) : null}
    </div>
  );
}
