"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/**
 * One row, two verbs, and the consequence of each written next to the button
 * that causes it — because "Approve" on a billing screen reads as bookkeeping
 * until you know it changes the customer's limits immediately.
 *
 * Neither button flips optimistically. Approve moves an entitlement, and the
 * row only disappears after the server confirms it did. A refused action
 * explains itself rather than reverting silently, and a race — two admins
 * opening the same request — comes back as "no longer open" instead of a
 * success that moved nothing.
 */
export function RequestRow({
  id,
  name,
  email,
  planName,
  note,
  createdAt,
  currentPlanName,
}: {
  id: string;
  name: string;
  email: string;
  /** Tier as the pricing page names it. The raw enum id never reaches the
      screen: `personal` in one place and `Personal` in another would make the
      operator read two different plans. */
  planName: string;
  note: string | null;
  createdAt: string;
  currentPlanName: string;
}) {
  const router = useRouter();
  const [pending, setPending] = useState<"approve" | "reject" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function act(action: "approve" | "reject") {
    if (pending) return;
    setPending(action);
    setError(null);
    try {
      const response = await fetch("/api/admin/requests", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id, action }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { error?: string };
        setError(body.error ?? "Could not update that request.");
        return;
      }
      router.refresh();
    } catch {
      setError("Could not reach the server. Nothing was changed.");
    } finally {
      setPending(null);
    }
  }

  const asked = new Date(createdAt).toLocaleDateString("en-GB");

  return (
    <article className="card admin-request">
      <div className="admin-request-head">
        <div className="admin-request-body">
          <h3 className="admin-request-title">{name || email}</h3>
          <p className="muted small admin-request-meta">
            <span className="mono">{email}</span> · asked for{" "}
            <strong>{planName}</strong> on {asked} · currently on{" "}
            <strong>{currentPlanName}</strong>
          </p>
          {note ? <p className="admin-request-note">“{note}”</p> : null}
          {error ? (
            <p className="form-error" role="alert">
              {error}
            </p>
          ) : null}
        </div>
        <div className="admin-request-actions">
          <button
            type="button"
            className="button button-sm"
            disabled={pending !== null}
            onClick={() => void act("approve")}
            title={`Move ${email} to ${planName} and close this request`}
          >
            {pending === "approve" ? "Approving…" : `Approve · move to ${planName}`}
          </button>
          <button
            type="button"
            className="button button-ghost button-sm"
            disabled={pending !== null}
            onClick={() => void act("reject")}
            title="Close the request without changing the plan"
          >
            {pending === "reject" ? "Rejecting…" : "Reject"}
          </button>
        </div>
      </div>
    </article>
  );
}
