"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/**
 * Delete an account, in two steps, with the consequences spelled out.
 *
 * The step structure matters because of what the second step destroys. Deleting
 * a `User` cascades to their sites, and from there to every crawl, page
 * snapshot, Search Console metric row and strategy report — irreversibly, with
 * no restore path. So this control:
 *
 * 1. Arms on the first click and then shows exactly what will be destroyed.
 * 2. Refuses to arm at all for the three accounts where deletion would be
 *    catastrophic, and says which rule stopped it rather than just failing.
 * 3. Requires the account's address to be typed. Not a prefix, not a
 *    substring — the exact address, verified server-side.
 *
 * The refusals are duplicated in the server, because a button that only looks
 * careful is a button an HTTP request can walk past. This one is the affordance;
 * `src/lib/admin/accounts.ts` is the enforcement.
 */
export function DeleteUserButton({
  userId,
  email,
  isSelf,
  isSuperadmin,
  isLastAdmin,
}: {
  userId: string;
  email: string;
  isSelf: boolean;
  isSuperadmin: boolean;
  isLastAdmin: boolean;
}) {
  const router = useRouter();
  const [armed, setArmed] = useState(false);
  const [typed, setTyped] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [inventory, setInventory] = useState<string | null>(null);

  const blocked = isSuperadmin
    ? "That is the superadmin account. Change SUPERADMIN_EMAIL first if you mean to remove it."
    : isSelf
      ? "You cannot delete the account you are signed in as."
      : isLastAdmin
        ? "That is the last admin. Deleting it would leave nobody able to grant the role."
        : null;

  async function remove() {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      const response = await fetch("/api/admin/users/delete", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ userId, confirmEmail: typed }),
      });
      const body = (await response.json().catch(() => ({}))) as {
        error?: string;
        inventory?: Record<string, number | boolean | string> | null;
      };
      if (!response.ok) {
        setError(body.error ?? "Could not delete that account.");
        // The server answers a refusal with the inventory, because the operator
        // asked "what does this account hold" by asking "can I delete it".
        if (body.inventory) setInventory(describe(body.inventory));
        setTyped("");
        return;
      }
      router.refresh();
    } catch {
      setError("Could not reach the server. Nothing was deleted.");
    } finally {
      setPending(false);
    }
  }

  if (blocked) {
    return (
      <span className="admin-delete-blocked">
        <button type="button" className="button button-ghost button-sm" disabled title={blocked}>
          Delete
        </button>
        <span className="muted small">{blocked}</span>
      </span>
    );
  }

  if (!armed) {
    return (
      <button
        type="button"
        className="button button-ghost button-sm admin-delete-arm"
        onClick={() => setArmed(true)}
        aria-label={`Delete the account ${email} and everything it owns`}
      >
        Delete
      </button>
    );
  }

  return (
    <div className="admin-delete">
      <p className="admin-delete-warning">
        <strong>Permanent.</strong> Deleting {email} also destroys every site
        they own, and with them every crawl, stored page, Search Console metric
        and strategy report. There is no restore.
      </p>
      <label className="field admin-delete-confirm">
        <span className="field-label">
          Type <span className="mono">{email}</span> to confirm
        </span>
        <input
          type="text"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          autoComplete="off"
          spellCheck={false}
          aria-label={`Type ${email} to confirm deletion`}
        />
      </label>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
      {inventory ? <p className="muted small">{inventory}</p> : null}
      <div className="admin-delete-actions">
        <button
          type="button"
          className="button button-sm"
          onClick={() => void remove()}
          disabled={pending || typed.trim().toLowerCase() !== email.toLowerCase()}
        >
          {pending ? "Deleting…" : "Delete permanently"}
        </button>
        <button
          type="button"
          className="button button-ghost button-sm"
          onClick={() => {
            setArmed(false);
            setTyped("");
            setError(null);
            setInventory(null);
          }}
          disabled={pending}
        >
          Keep the account
        </button>
      </div>
    </div>
  );
}

function describe(inv: Record<string, number | boolean | string>): string {
  const bits: string[] = [];
  const n = (k: string, label: string) => {
    const v = inv[k];
    if (typeof v === "number" && v > 0) bits.push(`${v} ${label}`);
  };
  n("sites", "sites");
  n("crawlRuns", "crawls");
  n("strategyReports", "strategy reports");
  n("gscConnections", "Search Console links");
  n("sessions", "active sessions");
  return bits.length > 0 ? `This account holds ${bits.join(", ")}.` : "This account holds no data.";
}