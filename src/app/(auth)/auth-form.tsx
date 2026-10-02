"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

/**
 * Sign in and sign up.
 *
 * One form, one mode toggle, rather than two pages. The fields are almost
 * identical and splitting them means the user lands on a page that is nearly the
 * one they just left.
 *
 * Password minimum is enforced server-side (12 characters) and mirrored here so
 * the user finds out before submitting. Client-side validation is for
 * convenience; the server is the authority.
 */

const MIN_PASSWORD = 12;

/**
 * Attach scans the user ran before they had an account.
 *
 * Best-effort by design: if the claim fails the user is still signed in and can
 * run a new audit, so blocking sign-in on it would trade a cosmetic problem for
 * a worse one.
 */
async function claimPendingScans(): Promise<void> {
  try {
    const res = await fetch("/api/claim", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({}),
    });
    if (!res.ok) return;
    const body = await res.json().catch(() => null);
    if (typeof body?.message === "string") {
      sessionStorage.setItem("claimMessage", body.message);
    }
  } catch {
    /* silent, and correctly so */
  }
}

export function AuthForm({
  mode = "signin",
  next,
}: {
  mode?: "signin" | "signup";
  /**
   * Where to go after signing in, already run through `safeNext` on the server.
   *
   * Sanitising server-side rather than in the browser means the hostile-input
   * handling has exactly one implementation and one test file, instead of one
   * per page that renders this form.
   */
  next?: string;
}) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setNotice(null);

    if (!email.trim()) {
      setError("Enter your email address.");
      return;
    }
    if (password.length < MIN_PASSWORD) {
      setError(`Passwords need at least ${MIN_PASSWORD} characters.`);
      return;
    }

    setBusy(true);
    try {
      if (mode === "signup") {
        const res = await fetch("/api/auth/sign-up/email", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            email: email.trim(),
            password,
            name: name.trim() || email.split("@")[0] || "Customer",
          }),
        });

        if (!res.ok) {
          const body = await res.json().catch(() => null);
          setError(body?.message ?? "Could not create that account.");
          return;
        }

        // Sign-up does not sign in, so do that now rather than making the user
        // type the password twice.
        await fetch("/api/auth/sign-in/email", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email: email.trim(), password }),
        });
      } else {
        const res = await fetch("/api/auth/sign-in/email", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email: email.trim(), password }),
        });

        if (!res.ok) {
          const body = await res.json().catch(() => null);
          // Deliberately not distinguishing "no such account" from "wrong
          // password". Telling an attacker which emails are registered is a free
          // enumeration oracle.
          setError("Email or password is not right.");
          return;
        }
      }

      // Attach any scans this email already has, before navigating away.
      //
      // Without this, someone who ran the free scan and *then* signed up lands on
      // an empty dashboard — the exact moment the product appears to have
      // forgotten them.
      await claimPendingScans();

      router.push(next ?? "/app");
      router.refresh();
    } catch {
      setError("Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-card">
      <h1 className="auth-title">
        {mode === "signup" ? "Create your account" : "Sign in"}
      </h1>
      <p className="muted small auth-sub">
        {mode === "signup"
          ? "Your sites and reports are private to your account from the first crawl."
          : "Welcome back."}
      </p>

      <form onSubmit={onSubmit} className="auth-form">
        {mode === "signup" ? (
          <label className="field">
            <span className="field-label">Name</span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete="name"
              placeholder="Chia Carlyle"
            />
          </label>
        ) : null}

        <label className="field">
          <span className="field-label">Email</span>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            required
            placeholder="you@company.com"
          />
        </label>

        <label className="field">
          <span className="field-label">Password</span>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={mode === "signup" ? "new-password" : "current-password"}
            required
            minLength={MIN_PASSWORD}
          />
          {mode === "signup" ? (
            <span className="field-hint">
              At least {MIN_PASSWORD} characters. A passphrase beats a short
              password.
            </span>
          ) : null}
        </label>

        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : null}
        {notice ? <p className="small muted">{notice}</p> : null}

        <button type="submit" className="button button-block" disabled={busy}>
          {busy
            ? "Working…"
            : mode === "signup"
              ? "Create account"
              : "Sign in"}
        </button>
      </form>

      <p className="small muted auth-switch">
        {mode === "signup" ? (
          <>
            Already have an account? <Link href="/signin">Sign in</Link>
          </>
        ) : (
          <>
            No account yet? <Link href="/signup">Start free</Link>
          </>
        )}
      </p>
    </div>
  );
}
