"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { PasswordInput } from "@/components/password-input";

const MIN_PASSWORD = 12;

/**
 * Choose a new password.
 *
 * ## How the token gets here
 *
 * Better Auth owns that flow and it is worth being explicit about, because it
 * involves a redirect chain that looks odd in the address bar:
 *
 * 1. `/forgot-password` posts to `/api/auth/request-password-reset` with
 *    `redirectTo = <origin>/reset-password`.
 * 2. The emailed link is Better Auth's `/api/auth/reset-password/<token>?callbackURL=…`
 *    — it does **not** point at this page directly.
 * 3. That endpoint validates the token and redirects here with
 *    `?token=VALID_TOKEN`, or `?error=INVALID_TOKEN` if it is stale or spent.
 *
 * So this component is written to be equally happy being handed a valid token,
 * an invalid one, or none at all, and to say something useful in all three cases.
 *
 * `Suspense` is required because `useSearchParams` opts a client component out of
 * static rendering.
 */
export function ResetPasswordForm() {
  return (
    <Suspense fallback={<p className="muted">Checking your link…</p>}>
      <ResetPasswordInner />
    </Suspense>
  );
}

function ResetPasswordInner() {
  const params = useSearchParams();
  const router = useRouter();

  const token = params.get("token");
  const error = params.get("error");

  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  // A link that arrives expired or already used. Common and not the user's
  // fault, so the fix is one click away.
  if (error) {
    return (
      <>
        <h1>This link has expired</h1>
        <p className="muted">
          Reset links work once and last an hour. Request a new one and it will
          arrive in a moment.
        </p>
        <p className="small muted">
          <Link href="/forgot-password">Send me a new link</Link>
        </p>
      </>
    );
  }

  if (!token) {
    return (
      <>
        <h1>Nothing to reset</h1>
        <p className="muted">
          This page needs a reset link. If you followed one from an email it may
          have been truncated — request a fresh one and open it directly.
        </p>
        <p className="small muted">
          <Link href="/forgot-password">Send me a reset link</Link>
          {" · "}
          <Link href="/signin">Back to sign in</Link>
        </p>
      </>
    );
  }

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;

    setFormError(null);
    setMessage(null);

    if (password.length < MIN_PASSWORD) {
      setFormError(`Use at least ${MIN_PASSWORD} characters.`);
      return;
    }
    if (password !== confirm) {
      setFormError("Those two passwords do not match.");
      return;
    }

    setBusy(true);

    try {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ newPassword: password, token }),
      });

      if (!res.ok) {
        const body = await res.json().catch(() => null);
        setFormError(
          body?.message ??
            "That link could not be used. It may already have been used once.",
        );
        return;
      }

      setMessage("Password updated. Taking you to sign in…");
      // Short pause so the confirmation is readable before the navigation.
      setTimeout(() => router.push("/signin"), 1400);
    } catch {
      setFormError("Could not reach the server. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h1>Choose a new password</h1>
      <p className="muted">
        Setting a new password signs you out everywhere else, so anyone using a
        stolen session is locked out.
      </p>

      <form onSubmit={onSubmit} className="auth-form">
        <PasswordInput
          value={password}
          onChange={setPassword}
          label="New password"
          hint={`At least ${MIN_PASSWORD} characters. A passphrase beats a short password.`}
          autoComplete="new-password"
          required
          disabled={busy}
        />

        <PasswordInput
          value={confirm}
          onChange={setConfirm}
          label="Confirm new password"
          autoComplete="new-password"
          required
          disabled={busy}
        />

        {formError ? (
          <p className="form-error" role="alert">
            {formError}
          </p>
        ) : null}
        {message ? (
          <p className="form-success" role="status">
            {message}
          </p>
        ) : null}

        <button type="submit" className="button button-block" disabled={busy}>
          {busy ? "Updating…" : "Update password"}
        </button>
      </form>
    </>
  );
}