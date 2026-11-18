"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/icon";
import { Spinner } from "@/components/spinner";
import { PROCESS_KIND_HEADER, PROCESS_LABEL_HEADER } from "@/lib/ui/process-store";

interface ConnectedAccount {
  id: string;
  email: string;
  properties: { siteId: string; propertyUrl: string; origin: string }[];
}

interface Props {
  siteId: string;
  connected: boolean;
  propertyUrl: string | null;
  accountEmail: string | null;
  lastSyncAt: string | null;
  lastError: string | null;
  /** A successful sync that needs explaining, e.g. a window with no data. */
  note: string | null;
  /** Google accounts already authorised, so a property can be attached without
   *  another consent flow. This is what makes the agency workflow viable. */
  accounts: ConnectedAccount[];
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
  accounts,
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
        headers: {
          "content-type": "application/json",
          [PROCESS_LABEL_HEADER]: "Syncing Search Console",
          [PROCESS_KIND_HEADER]: "sync",
        },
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
        headers: {
          "content-type": "application/json",
          [PROCESS_LABEL_HEADER]: "Disconnecting Search Console",
          [PROCESS_KIND_HEADER]: "sync",
        },
        body: JSON.stringify({ siteId }),
      });
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  /**
 * Attach this site to a Google account that is already authorised.
 *
 * Asks the server to find the matching property rather than taking a URL from
 * the user: the matching rules already know about domain vs prefix
 * properties, www and scheme differences, and a mistyped path here would
 * silently create a second site record for the same website.
 */
  async function attach(accountId: string) {
    setBusy(true);
    setError(null);
    setMessage(null);

    try {
      const available = await fetch("/api/gsc/properties", {
        method: "PUT",
        headers: {
          "content-type": "application/json",
          [PROCESS_LABEL_HEADER]: "Checking Search Console access",
          [PROCESS_KIND_HEADER]: "sync",
        },
        body: JSON.stringify({ accountId }),
      });

      if (!available.ok) {
        const detail = await available.json().catch(() => ({}));
        setError(detail.error ?? "Could not list properties.");
        return;
      }

      const { available: properties } = await available.json();

      if (!properties || properties.length === 0) {
        setError(
          "That account has no unlinked Search Console properties left. Every property it can read is already attached.",
        );
        return;
      }

      if (properties.length === 1) {
        await link(accountId, properties[0]);
        return;
      }

      // More than one property: let the user choose rather than guessing.
      setMessage(
        `That account can read ${properties.length} properties. Pick the one for this site: ${properties.join(", ")}`,
      );
    } catch {
      setError("Could not reach the server.");
    } finally {
      setBusy(false);
    }
  }

  async function link(accountId: string, propertyUrl: string) {
    setBusy(true);
    try {
      const response = await fetch("/api/gsc/properties", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          [PROCESS_LABEL_HEADER]: "Attaching Search Console property",
          [PROCESS_KIND_HEADER]: "sync",
        },
        body: JSON.stringify({ accountId, propertyUrl }),
      });

      const data = await response.json();

      if (!response.ok) {
        setError(data.error ?? "Could not attach that property.");
        return;
      }

      setMessage("Property attached. Pulling data…");
      router.refresh();
    } catch {
      setError("Could not reach the server.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card stat-card gsc-panel panel-anchor" id="search-console">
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
                <Icon name="connect" size={15} /> Reconnect Search Console
              </a>
            ) : (
              <button className="button button-sm" onClick={sync} disabled={busy}>
                {busy ? (
                  <>
                    <Spinner /> Syncing…
                  </>
                ) : (
                  <>
                    <Icon name="refresh" size={15} /> Sync now
                  </>
                )}
              </button>
            )}
            <button className="button button-sm button-ghost" onClick={disconnect} disabled={busy}>
              <Icon name="unlink" size={15} /> Unlink
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="small muted">
            Connect to pull impressions, positions and clicks. Read-only access;
            we never request write permission to your property.
          </p>

          {/* The agency path: one consent per Google account, then attach each
              client's property to it. Re-running OAuth per client is the thing
              that made this unusable at agency scale. */}
          {accounts.length > 0 ? (
            <div className="attach-block">
              <span className="queries-label">Already authorised accounts</span>
              {accounts.map((account) => (
                <div className="attach-row" key={account.id}>
                  <span className="small truncate" title={account.email}>
                    {account.email}
                    <span className="muted">
                      {" "}
                      · {account.properties.length} propert
                      {account.properties.length === 1 ? "y" : "ies"}
                    </span>
                  </span>
                  <button
                    className="button button-sm button-ghost"
                    onClick={() => attach(account.id)}
                    disabled={busy}
                  >
                    <Icon name="connect" size={15} /> Attach property
                  </button>
                </div>
              ))}
              <p className="small muted">
                Attaching finds this site&apos;s property on that account without a
                new consent flow.
              </p>
            </div>
          ) : null}

          <a
            className="button button-sm"
            href={`/api/gsc/connect?siteId=${encodeURIComponent(siteId)}`}
          >
            <Icon name="connect" size={15} /> Connect a Google account
          </a>
        </>
      )}

      {message ? <p className="small tone-good">{message}</p> : null}
      {error ? <p className="small tone-bad">{error}</p> : null}
    </div>
  );
}