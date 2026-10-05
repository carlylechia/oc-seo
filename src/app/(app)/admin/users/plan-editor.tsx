"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/**
 * One form per row: pick a tier, press Save. No JavaScript is required to
 * understand what it does, and the value is never sent until the button is
 * pressed, so changing the select by accident cannot move an account.
 *
 * The row re-renders from the database after the server confirms the change.
 * Optimistic state is deliberately not used here: this is a billing field, and
 * a plan that appears to have moved when it did not is worse than a plan that
 * visibly did not.
 */
export function PlanEditor({
  userId,
  userEmail,
  currentPlan,
  plans,
}: {
  userId: string;
  /** Named in the control's own label: a plan select with no stated subject is
      a control an operator can apply to the wrong row. */
  userEmail: string;
  currentPlan: string;
  /** Tiers and their labels, passed down so the options cannot drift from `PLANS`. */
  plans: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [value, setValue] = useState(currentPlan);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      const response = await fetch("/api/admin/users/plan", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ userId, plan: value }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { error?: string };
        setError(body.error ?? "Could not move that plan.");
        return;
      }
      router.refresh();
    } catch {
      setError("Could not reach the server. Nothing was changed.");
    } finally {
      setPending(false);
    }
  }

  const unchanged = value === currentPlan;

  return (
    <span className="admin-plan-cell">
      <span className="admin-plan-controls">
        <select
          value={value}
          onChange={(event) => setValue(event.target.value)}
          className="audit-select"
          aria-label={`Plan for ${userEmail}, currently ${currentPlan}`}
        >
          {plans.map((plan) => (
            <option key={plan.id} value={plan.id}>
              {plan.name}
            </option>
          ))}
        </select>
        <button
          className="button button-sm"
          type="button"
          disabled={pending || unchanged}
          onClick={() => void save()}
        >
          {pending ? "Saving…" : "Save"}
        </button>
      </span>
      {unchanged && !pending ? (
        <span className="muted small admin-hint">unchanged</span>
      ) : null}
      {error ? <span className="form-error admin-inline-error">{error}</span> : null}
    </span>
  );
}
