"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { PasswordInput } from "@/components/password-input";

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
    // Sign-up only. On sign-in the length is not this form's business: the account
    // either exists with a valid password or it does not, and rejecting locally
    // would both misdescribe the problem ("needs at least 12 characters" when the
    // real issue is a wrong password) and confirm the password policy to someone
    // probing an address that may not even be registered.
    if (mode === "signup" && password.length < MIN_PASSWORD) {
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
              /* Deliberately not a real person's name. "Chia Carlyle" was
                 here as an example and it reads as though the field is
                 pre-filled with the site owner, which is both odd for
                 every other user and quietly identifying for one. */
              placeholder="Your name"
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

        {/* PasswordInput renders its own `<label>` with an explicit htmlFor/id.
            It cannot sit inside this page's usual wrapping `<label>`, because
            that would put the show/hide `<button>` inside the input's label and
            corrupt its accessible name. */}
        <PasswordInput
          value={password}
          onChange={setPassword}
          label="Password"
          hint={
            mode === "signup"
              ? `At least ${MIN_PASSWORD} characters. A passphrase beats a short password.`
              : undefined
          }
          autoComplete={mode === "signup" ? "new-password" : "current-password"}
          required
          disabled={busy}
        />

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

      {/* Sign-in only: a sign-up form has no password to have forgotten yet. */}
        {mode === "signin" ? (
          <p className="small muted auth-switch">
            <Link href="/forgot-password">Forgot your password?</Link>
          </p>
        ) : null}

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
