"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/**
 * One toggle per row.
 *
 * The button only reads "Make admin" again after the server confirms it. A
 * control that flips its own label optimistically shows a role the database
 * does not have — and the next page load would quietly contradict it, which is
 * exactly the kind of lie a privilege screen must not tell. Any refusal comes
 * back as the server's own words.
 */
export function AdminFlagToggle({ email, current }: { email: string; current: boolean }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function flip() {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      const response = await fetch("/api/admin/admins", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, admin: !current }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { error?: string };
        setError(body.error ?? "Could not change that role.");
        return;
      }
      router.refresh();
    } catch {
      setError("Could not reach the server. Nothing was changed.");
    } finally {
      setPending(false);
    }
  }

  return (
    <span>
      <button
        type="button"
        className={current ? "button button-sm" : "button button-ghost button-sm"}
        onClick={() => void flip()}
        disabled={pending}
        aria-pressed={current}
      >
        {pending ? "Saving…" : current ? "Remove admin" : "Make admin"}
      </button>
      {error ? <span className="form-error admin-inline-error">{error}</span> : null}
    </span>
  );
}
