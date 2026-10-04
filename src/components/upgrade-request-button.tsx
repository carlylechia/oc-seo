"use client";

import { useState } from "react";

/**
 * Ask the operator to move our plan.
 *
 * Checkout does not exist yet, so "upgrade" is a human handoff: the request
 * reaches the operator (by email, or in the server log when the provider is
 * not configured) saying which tier we asked for, and the account stays on
 * its current plan until the operator moves it with `npm run plans:set`.
 * Hiding that indirection is a lie in a link; this is the honest version.
 */
export function UpgradeRequestButton({ expired = false }: { expired?: boolean }) {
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
        body: JSON.stringify({}),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { error?: string };
        setState({
          phase: "error",
          note: body.error ?? "Could not send the request.",
        });
        return;
      }
      setState({ phase: "sent" });
    } catch {
      setState({ phase: "error", note: "Could not reach the server." });
    }
  }

  if (state.phase === "sent") {
    return (
      <p className="muted small">
        Request sent. We will reply to your account address with the next step
        — an invoice or a manual checkout link. Nothing is guaranteed until you
        hear back, and your current plan runs exactly as before until then.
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
            ? "Ask for a plan"
            : "Upgrade"}
      </button>
      {state.phase === "error" ? (
        <p className="form-error">{state.note}</p>
      ) : null}
      <p className="muted small" style={{ marginTop: 6 }}>
        Sends a request to the operator. Requesting never changes your plan;
        it only asks, and nothing is charged until a person confirms it.
      </p>
    </>
  );
}
