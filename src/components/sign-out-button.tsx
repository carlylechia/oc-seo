"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

/**
 * Sign out.
 *
 * ## Why this is a component and not a plain `<form>`
 *
 * It was:
 *
 * ```tsx
 * <form action="/api/auth/sign-out" method="post">
 *   <button type="submit">Sign out</button>
 * </form>
 * ```
 *
 * A native form POST sends `Content-Type: application/x-www-form-urlencoded`.
 * Better Auth's endpoints only accept `application/json` and reply
 * **`415 Unsupported Media Type`** to anything else. So the button appeared to
 * work, the request was sent, and the user stayed signed in — with no error
 * shown anywhere, because the 415 was returned to a form navigation the browser
 * discarded. Found by clicking the button and checking the access log, not by
 * reading the code.
 *
 * The `fetch` below sends the header Better Auth requires, then redirects
 * client-side. `router.refresh()` matters as much as the redirect: without it
 * the Next.js router keeps serving the cached server component tree, so the
 * header would still show the signed-in email even after the cookie is gone.
 */
export function SignOutButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function signOut() {
    if (busy) return;
    setBusy(true);

    try {
      await fetch("/api/auth/sign-out", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      });
    } catch {
      // Deliberately ignored. Even if the request fails we still send the user
      // to the marketing site: staying put with a spinner forever is a worse
      // failure than a stale-looking page they can retry from.
    } finally {
      setBusy(false);
      router.push("/");
      router.refresh();
    }
  }

  return (
    <button
      type="button"
      onClick={signOut}
      disabled={busy}
      className="button button-ghost button-sm"
    >
      {busy ? "Signing out…" : "Sign out"}
    </button>
  );
}