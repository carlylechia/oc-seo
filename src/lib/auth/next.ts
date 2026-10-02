/**
 * Where to send a user after they sign in or sign up.
 *
 * `/app` redirects to `/signin?next=/app` when there is no session, so the form
 * has to be able to return the user to wherever they were actually trying to
 * reach. It previously ignored `next` entirely and always went to `/app`.
 *
 * ## The part that matters: this is an open redirect unless validated
 *
 * The naive implementation — `router.push(searchParams.next)` — turns the sign-in
 * page into a phishing tool. An attacker sends a victim to
 *
 * ```
 * https://our-real-site.com/signin?next=https://evil.example/login
 * ```
 *
 * the victim types their real password into our genuine sign-in form, we sign
 * them in, and then bounce them to a convincing copy of the dashboard that asks
 * for their password again. The credential capture happens on a domain the
 * victim has no reason to distrust, because we sent them there.
 *
 * So the value is treated as untrusted input and only accepted when it is a
 * plain in-site path.
 */

/** Where users go when no valid `next` was supplied. */
export const DEFAULT_AFTER_AUTH = "/app";

/**
 * Return `candidate` if it is a safe same-site path, else `fallback`.
 *
 * The three checks, and what each one stops:
 *
 * 1. **Must be a string.** `?next` can be absent, or repeated (`?next=a&next=b`),
 *    which makes it an array. `Array.isArray` first, or `.startsWith` is not a
 *    function and the page 500s on a malformed link.
 * 2. **Must start with a single `/`.** This rejects `https://evil.example` and
 *    `javascript:alert(1)`. Note that `//evil.example` also starts with `/` and
 *    is a *protocol-relative* URL — the browser treats it as absolute — so the
 *    second character is checked too.
 * 3. **Must not contain a backslash.** Browsers normalise `\` to `/` in URLs, so
 *    `/\evil.example` and `/%5Cevil.example` would both slip past a check that
 *    only looks for `//`. Rejecting `\` outright closes that.
 *
 * Anything failing these returns the fallback, so the worst case is a user
 * landing on the dashboard instead of where they asked — never on another site.
 */
export function safeNext(
  candidate: string | string[] | undefined | null,
  fallback: string = DEFAULT_AFTER_AUTH,
): string {
  if (typeof candidate !== "string") return fallback;
  if (!candidate.startsWith("/")) return fallback;
  if (candidate.startsWith("//")) return fallback;
  if (candidate.includes("\\")) return fallback;
  return candidate;
}