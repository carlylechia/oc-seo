"use client";

import { useState } from "react";

/**
 * Ask the operator to move our plan.
 *
 * Checkout does not exist yet, so "upgrade" is a human handoff: the request
 * is queued where an admin can see it, an email tells them it arrived, and
 * the account stays on its current plan until a person approves it after
 * payment. Hiding that indirection is a lie in a link; this is the honest
 * version.
 *
 * One button per tier the account can actually move to. A single unqualified
 * "Upgrade" would leave the choice to the customer's guesswork and the admin
 * to guess which tier they meant — and the admin queue's approve action moves
 * the plan, so an ambiguous request is an ambiguous entitlement.
 */
export function UpgradeRequestButton({
  plan,
  planName,
  price,
  expired = false,
}: {
  plan: "personal" | "agency";
  planName: string;
  price: string;
  expired?: boolean;
}) {
  const [state, setState] = useState<
    { phase: "idle" | "sending" | "sent" | "error"; note?: string }
  >({ phase: "idle" });

  async function request() {
    if (state.phase === "sending") return;
    setState({ phase: "sending" });
    try {
      const response = await fetch("/api/upgrade-request", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ plan }),
      });
      const body = (await response.json().catch(() => ({}))) as { note?: string };
      if (!response.ok) {
        setState({ phase: "error", note: body.note ?? "Could not send the request." });
        return;
      }
      // The server can accept the request and still fail to notify by email.
      // Say which happened instead of collapsing both into "sent".
      setState({ phase: "sent", note: body.note });
    } catch {
      setState({ phase: "error", note: "Could not reach the server." });
    }
  }

  if (state.phase === "sent") {
    return (
      <p className="muted small" role="status">
        {state.note ??
          `Request for ${planName} sent. We will reply to your account address with the next step — an invoice or a manual checkout link. Nothing is charged and no limits change until a person confirms it.`}
      </p>
    );
  }

  return (
    <>
      <button
        type="button"
        className="button"
        disabled={state.phase === "sending"}
        onClick={request}
      >
        {state.phase === "sending"
          ? "Sending…"
          : expired
            ? `Ask for ${planName}`
            : `Move to ${planName}`}
        <span className="button-price"> · {price}</span>
      </button>
      {state.phase === "error" ? (
        <p className="form-error">{state.note}</p>
      ) : null}
    </>
  );
}
