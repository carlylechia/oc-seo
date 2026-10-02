"use client";

import { useState } from "react";
import Link from "next/link";

/**
 * Request a password reset link.
 *
 * ## Why this page never says whether an account exists
 *
 * The endpoint returns an identical response either way — same status, same
 * body, and a dummy token generation plus a database lookup on the unknown
 * address so the timing does not give it away. This form must not undo that by
 * branching on the result.
 *
 * So there is exactly **one** success message, shown regardless:
 *
 * > If that address has an account here, we've sent a link to it. It expires in
 * > one hour.
 *
 * A page that said "we can't find that address" would let anyone test whether a
 * competitor is a customer — which is a cheap way to build a prospect list, and
 * a privacy problem regardless of what the attacker does with it.
 *
 * The same reasoning applies to errors. A genuine failure (network down, a bug)
 * is reported, because silently swallowing it would leave someone waiting for an
 * email that is never coming.
 */
export function ForgotPasswordForm() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;

    if (!email.trim()) {
      setError("Enter the email address you signed up with.");
      return;
    }

    setBusy(true);
    setError(null);

    try {
      const res = await fetch("/api/auth/request-password-reset", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: email.trim(),
          // Where Better Auth sends the user once the token is validated.
          redirectTo: `${window.location.origin}/reset-password`,
        }),
      });

      if (!res.ok) {
        const body = await res.json().catch(() => null);
        setError(body?.message ?? "Something went wrong. Try again.");
        return;
      }

      setSent(true);
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  if (sent) {
    return (
      <div className="auth-form">
        <h1>Check your email</h1>
        <p className="muted">
          If <strong>{email.trim()}</strong> has an account here, we have sent a
          link to it. It works once and expires in one hour.
        </p>
        <p className="muted small">
          Nothing arrived? Check spam, then try again — or{" "}
          <Link href="/signin">go back to sign in</Link>.
        </p>
      </div>
    );
  }

  return (
    <>
      <h1>Reset your password</h1>
      <p className="muted">
        Enter the address you signed up with and we will send you a link to
        choose a new password.
      </p>

      <form onSubmit={onSubmit} className="auth-form">
        <label className="field">
          <span className="field-label">Email</span>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            required
            disabled={busy}
            placeholder="you@company.com"
          />
        </label>

        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : null}

        <button type="submit" className="button button-block" disabled={busy}>
          {busy ? "Sending…" : "Send the reset link"}
        </button>

        <p className="small muted auth-alt">
          Remembered it? <Link href="/signin">Sign in instead</Link>
        </p>
      </form>
    </>
  );
}