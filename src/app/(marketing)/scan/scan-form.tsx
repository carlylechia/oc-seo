"use client";

import { useState } from "react";
import Link from "next/link";
import { Spinner } from "@/components/spinner";
import { Icon } from "@/components/icon";
import { PROCESS_KIND_HEADER, PROCESS_LABEL_HEADER } from "@/lib/ui/process-store";

/**
 * The free scan form.
 *
 * One field and a button, plus an email box below. The order matters: the URL is
 * what they came for, and asking for the address first — before showing anything
 * — is the wall this product exists to avoid.
 *
 * `marketingOptIn` starts unchecked and stays separate from the transactional
 * permission to send the report. Bundling them into one pre-ticked box is the
 * pattern that draws regulatory attention, and it would make our deliverability
 * worse besides.
 */

export function ScanForm({ compact = false }: { compact?: boolean }) {
  const [url, setUrl] = useState("");
  const [email, setEmail] = useState("");
  const [marketingOptIn, setMarketingOptIn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    reportUrl: string;
    score?: number;
    emailSent: boolean;
    /** Public-safe copy only. Never the provider's reason. */
    emailMessage?: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    if (!url.trim()) {
      setError("Enter the domain of the site you want scanned.");
      return;
    }
    if (!email.trim()) {
      setError("Enter an email address so we can send you the report.");
      return;
    }

    setBusy(true);
    try {
      const res = await fetch("/api/leads", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          [PROCESS_LABEL_HEADER]: `Scanning ${url.trim()}`,
          [PROCESS_KIND_HEADER]: "audit",
        },
        body: JSON.stringify({ url: url.trim(), email: email.trim(), marketingOptIn }),
      });

      const body = await res.json().catch(() => null);

      if (!res.ok) {
        setError(body?.error ?? "That scan could not run.");
        return;
      }

      setResult({
        reportUrl: body.reportUrl,
        score: body.score,
        emailSent: body.emailSent,
        emailMessage: body.emailMessage,
      });
    } catch {
      setError("Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  if (result) {
    return (
      <div className="card scan-result">
        <p className="eyebrow">Scan complete</p>
        <h3 className="scan-result-title">
          {result.score != null ? `Scored ${result.score}/100` : "Your report is ready"}
        </h3>
        <p className="muted">
          {result.emailSent ? (
            <>
              The report is on its way to <strong>{email}</strong>. Check spam if it
              has not arrived in a couple of minutes.
            </>
          ) : (
            <>
              <strong>We could not send the email just now.</strong>{" "}
              {result.emailMessage ?? "Nothing is wrong with your request."}{" "}
              Nothing was charged, your address was not passed to anyone, and the
              full report is on the link below — which stays live whether or not
              the email arrives.
            </>
          )}
        </p>

        <div className="hero-actions">
          <Link href={result.reportUrl} className="button">
            Open the report
          </Link>
          <button
            type="button"
            className="button button-ghost"
            onClick={() => setResult(null)}
          >
            Scan another site
          </button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className={compact ? "scan-form is-compact" : "scan-form"}>
      <div className="scan-row">
        <label className="field scan-url">
          <span className="field-label">Your website</span>
          <span className="domain-input">
            <span className="domain-prefix" aria-hidden="true">
              https://
            </span>
            <input
              type="text"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="example.com"
              required
              autoComplete="url"
              inputMode="url"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
            />
          </span>
        </label>

        <label className="field scan-email">
          <span className="field-label">Send the report to</span>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@company.com"
            required
            autoComplete="email"
          />
        </label>

        <button type="submit" className="button scan-submit" disabled={busy}>
          {busy ? (
            <>
              <Spinner /> Scanning…
            </>
          ) : (
            <>
              <Icon name="radar" size={17} /> Scan my site
            </>
          )}
        </button>
      </div>

      <label className="consent-check scan-consent">
        <input
          type="checkbox"
          checked={marketingOptIn}
          onChange={(e) => setMarketingOptIn(e.target.checked)}
        />
        <span className="small muted">
          Also send me product email. Unchecked by default — the report itself is
          sent either way, because you asked for it.
        </span>
      </label>

      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}

      <p className="small muted scan-footnote">
        Ten pages, no account, no card. Enter the domain only — we add{" "}
        <code className="inline">https://</code>, and only secure sites are
        supported for now. We do not sell addresses or pass them to anyone.
      </p>
    </form>
  );
}
