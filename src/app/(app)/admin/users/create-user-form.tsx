"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/**
 * Provision an account.
 *
 * ## Why the password is generated rather than typed here
 *
 * Two reasons, and the second is the real one:
 *
 * 1. A superadmin choosing somebody else's password is a bad habit that ends
 *    in the same password across accounts.
 * 2. There is nowhere to *recover* it. It is returned once, in this response,
 *    and only its scrypt hash is ever stored. So the honest shape of this
 *    control is "here is the password, now pass it on", not "set a password
 *    now, you can check it later".
 *
 * The value is offered with a copy button because the realistic use is pasting
 * it into a message to the person who asked, and transcribing 20 characters by
 * hand is how a typo becomes a support ticket.
 *
 * Nothing here is optimistic: the account only exists after the server confirms,
 * and the password only appears once it has.
 */
export function CreateUserForm({ plans }: { plans: { id: string; name: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [plan, setPlan] = useState("trial");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<{ email: string; password: string } | null>(null);
  const [copied, setCopied] = useState(false);

  async function submit() {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      const response = await fetch("/api/admin/users/create", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, name, plan }),
      });
      const body = (await response.json().catch(() => ({}))) as {
        error?: string;
        user?: { email: string };
        password?: string;
      };
      if (!response.ok || !body.user || !body.password) {
        setError(body.error ?? "Could not create that account.");
        return;
      }
      setCreated({ email: body.user.email, password: body.password });
      setEmail("");
      setName("");
      router.refresh();
    } catch {
      setError("Could not reach the server. Nothing was created.");
    } finally {
      setPending(false);
    }
  }

  async function copy() {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(created.password);
      setCopied(true);
      // Reset the confirmation rather than leaving a permanent "copied" badge,
      // which would imply the password is still sitting on the screen later.
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Could not reach the clipboard. Select the password and copy it by hand.");
    }
  }

  function reset() {
    setCreated(null);
    setCopied(false);
    setOpen(false);
  }

  if (!open) {
    return (
      <button type="button" className="button" onClick={() => setOpen(true)}>
        Create an account
      </button>
    );
  }

  if (created) {
    return (
      <div className="card admin-created" role="status">
        <p className="section-title" style={{ marginBottom: 4 }}>
          {created.email} created
        </p>
        <p className="muted small">
          A password was generated. This is the only time it is shown — it is
          stored hashed and cannot be retrieved again, so pass it on now.
        </p>
        <div className="admin-created-password">
          <code className="mono">{created.password}</code>
          <button type="button" className="button button-ghost button-sm" onClick={() => void copy()}>
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
        <p className="muted small" style={{ marginTop: 8 }}>
          The account is not email-verified, because nothing has proved it
          controls that address. Once{" "}
          <code>RESEND_API_KEY</code> is configured, a password reset from the
          sign-in page is the way to hand over a password the customer chooses.
        </p>
        <button type="button" className="button button-sm" onClick={reset}>
          Done
        </button>
      </div>
    );
  }

  return (
    <div className="card admin-create">
      <div className="admin-create-grid">
        <label className="field">
          <span className="field-label">Email</span>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="customer@example.com"
            autoComplete="off"
          />
        </label>
        <label className="field">
          <span className="field-label">Name</span>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Optional"
            autoComplete="off"
          />
        </label>
        <label className="field">
          <span className="field-label">Plan</span>
          <select value={plan} onChange={(e) => setPlan(e.target.value)}>
            {plans.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="admin-create-actions">
        <button
          type="button"
          className="button button-sm"
          onClick={() => void submit()}
          disabled={pending || email.trim().length === 0}
        >
          {pending ? "Creating…" : "Create account"}
        </button>
        <button
          type="button"
          className="button button-ghost button-sm"
          onClick={() => setOpen(false)}
          disabled={pending}
        >
          Cancel
        </button>
      </div>
    </div>
  );
}