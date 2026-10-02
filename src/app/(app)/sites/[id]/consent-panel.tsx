"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

interface Props {
  siteId: string;
  granted: boolean;
  grantedAt: string | null;
  /** Available so the checkbox can show which account it applies to. */
  accountEmail: string | null;
  connected: boolean;
}

/**
 * AI processing consent.
 *
 * Shown next to the generate button rather than buried in settings, because the
 * moment it matters is the moment someone is about to send data to a third
 * party. The checkbox must be actively ticked — it is never pre-ticked.
 */
export function ConsentPanel({
  siteId,
  granted,
  grantedAt,
  accountEmail,
  connected,
}: Props) {
  const router = useRouter();
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!connected) return null;

  async function submit(nextGranted: boolean) {
    setBusy(true);
    setError(null);

    try {
      const response = await fetch("/api/consent", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          siteId,
          granted: nextGranted,
          // Consent has to be attributable. Reusing the connected Google
          // account is the natural answer to "who agreed to this".
          email: accountEmail ?? "unknown",
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        setError(data.error ?? "Could not save your choice.");
        return;
      }

      setChecked(false);
      router.refresh();
    } catch {
      setError("Could not reach the server.");
    } finally {
      setBusy(false);
    }
  }

  if (granted) {
    return (
      <div className="card consent-card consent-granted">
        <div className="gsc-head">
          <h3>AI processing consent</h3>
          <span className="badge badge-good">granted</span>
        </div>

        <p className="small">
          You have agreed that this site&apos;s page URLs, search queries and
          performance metrics may be sent to our AI provider when you generate a
          written report.
          {grantedAt ? ` Given ${new Date(grantedAt).toLocaleString()}.` : ""}
        </p>

        <button
          className="button button-sm button-ghost"
          onClick={() => submit(false)}
          disabled={busy}
        >
          {busy ? "Saving…" : "Withdraw consent"}
        </button>

        <p className="small muted">
          Withdrawing stops future reports. Previously generated reports stay
          until you delete them. Rankings and findings are unaffected.
        </p>

        {error ? <p className="small tone-bad">{error}</p> : null}
      </div>
    );
  }

  return (
    <div className="card consent-card">
      <div className="gsc-head">
        <h3>AI processing consent</h3>
        <span className="badge badge-warn">required for the written plan</span>
      </div>

      <p className="small">
        To generate a written strategy report, we must send some of this
        site&apos;s data to our AI provider. Exactly what leaves:
      </p>

      <ul className="consent-list">
        <li>Your page URLs and the search queries they receive</li>
        <li>Clicks, impressions, click-through rate and average position for those queries</li>
        <li>The scores and findings the tool has already computed</li>
      </ul>

      <ul className="consent-notes">
        <li>This data is not used to train any model.</li>
        <li>It is sent only when you generate a report, not on every sync.</li>
        <li>Scores, rankings and findings work without it.</li>
      </ul>

      <label className="consent-check">
        <input
          type="checkbox"
          checked={checked}
          onChange={(event) => setChecked(event.target.checked)}
          disabled={busy}
        />
        <span>
          I agree to this site&apos;s search data being processed as described
          above
          {accountEmail ? (
            <>
              {" "}
              <span className="muted">(as {accountEmail})</span>
            </>
          ) : null}
          .
        </span>
      </label>

      <button
        className="button button-sm"
        onClick={() => submit(true)}
        disabled={!checked || busy}
      >
        {busy ? "Saving…" : "Save consent"}
      </button>

      {!checked ? (
        <p className="small muted">
          Tick the box to enable the written plan. The ranked opportunities below
          are unaffected and work without it.
        </p>
      ) : null}

      {error ? <p className="small tone-bad">{error}</p> : null}
    </div>
  );
}