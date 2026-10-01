"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

interface Props {
  siteId: string;
  connected: boolean;
  propertyUrl: string | null;
  accountEmail: string | null;
  lastSyncAt: string | null;
  lastError: string | null;
  /** A successful sync that needs explaining, e.g. a window with no data. */
  note: string | null;
}

/**
 * Search Console connection and sync controls.
 *
 * The connect action is a plain link to the server route, not fetch(): the
 * OAuth handshake is a top-level navigation to Google and back, which fetch()
 * cannot do.
 */
export function GscPanel({
  siteId,
  connected,
  propertyUrl,
  accountEmail,
  lastSyncAt,
  lastError,
  note,
}: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(lastError);
  // Set when the last failure was a revoked credential. Retrying is pointless
  // in that case, so the panel offers "Reconnect" instead of "Try again".
  const [needsReconnect, setNeedsReconnect] = useState(false);

  async function sync() {
    setBusy(true);
    setError(null);
    setMessage(null);

    try {
      const response = await fetch("/api/gsc/sync", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ siteId, days: 90 }),
      });

      const data = await response.json();

      if (!response.ok) {
        setError(data.error ?? "Sync failed.");
        setNeedsReconnect(Boolean(data.requiresReconnect));
        return;
      }

      setNeedsReconnect(false);
      setMessage(
        `Pulled ${data.rows.toLocaleString()} rows and found ${data.opportunityCount} opportunities.`,
      );
      router.refresh();
    } catch {
      setError("Could not reach the server.");
    } finally {
      setBusy(false);
    }
  }

  async function disconnect() {
    if (!confirm("Disconnect Search Console and delete all stored performance data?")) {
      return;
    }

    setBusy(true);
    try {
      await fetch("/api/gsc/disconnect", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ siteId }),
      });
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card stat-card gsc-panel">
      <div className="gsc-head">
        <h3>Search Console</h3>
        <span className={`badge ${connected ? "badge-good" : "badge-muted"}`}>
          {connected ? "connected" : "not connected"}
        </span>
      </div>

      {connected ? (
        <>
          {needsReconnect ? (
            <p className="small tone-bad">
              Your Google access has expired or been revoked. Reconnect to resume
              syncing.
            </p>
          ) : null}

          <p className="small mono truncate" title={propertyUrl ?? undefined}>
            {propertyUrl}
          </p>
          {accountEmail ? <p className="small muted">{accountEmail}</p> : null}
          {note ? <p className="small sync-note">ⓘ {note}</p> : null}

          <p className="small muted">
            {lastSyncAt ? `Last synced ${new Date(lastSyncAt).toLocaleString()}` : "Not synced yet"}
          </p>

          <div className="gsc-actions">
            {needsReconnect ? (
              // Retrying a revoked grant cannot succeed, so offer the only
              // action that works.
              <a
                className="button button-sm"
                href={`/api/gsc/connect?siteId=${encodeURIComponent(siteId)}`}
              >
                Reconnect Search Console
              </a>
            ) : (
              <button className="button button-sm" onClick={sync} disabled={busy}>
                {busy ? "Syncing…" : "Sync now"}
              </button>
            )}
            <button className="button button-sm button-ghost" onClick={disconnect} disabled={busy}>
              Disconnect
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="small muted">
            Connect to pull impressions, positions and clicks. Read-only access;
            we never request write permission to your property.
          </p>
          <a
            className="button button-sm"
            href={`/api/gsc/connect?siteId=${encodeURIComponent(siteId)}`}
          >
            Connect Search Console
          </a>
        </>
      )}

      {message ? <p className="small tone-good">{message}</p> : null}
      {error ? <p className="small tone-bad">{error}</p> : null}
    </div>
  );
}