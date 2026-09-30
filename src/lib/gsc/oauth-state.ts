import { cookies } from "next/headers";
import { randomBytes } from "node:crypto";

/**
 * CSRF state for the OAuth handshake, stored in an httpOnly cookie.
 *
 * The flow starts in a browser and returns via a redirect, so the state has to
 * survive in something the callback can read. A cookie the callback verifies
 * against the query parameter is what prevents an attacker from tricking a user
 * into connecting the attacker's Search Console account.
 *
 * Two cookies are used: one holds the state, the other binds the site being
 * connected, so the callback knows which local record to attach the token to.
 */

const STATE_COOKIE = "gsc_oauth_state";
const SITE_COOKIE = "gsc_oauth_site";
const STATE_TTL_SECONDS = 600;

export async function createOAuthState(siteId: string): Promise<string> {
  const state = randomBytes(24).toString("base64url");
  const store = await cookies();

  store.set(STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: "lax", // must survive the Google redirect back to us
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: STATE_TTL_SECONDS,
  });

  store.set(SITE_COOKIE, siteId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: STATE_TTL_SECONDS,
  });

  return state;
}

/** Read and clear the stored state. Returns null when absent. */
export async function consumeOAuthState(): Promise<{ state: string; siteId: string } | null> {
  const store = await cookies();
  const state = store.get(STATE_COOKIE)?.value;
  const siteId = store.get(SITE_COOKIE)?.value;

  // Clear regardless of outcome: a state value is single-use.
  store.delete(STATE_COOKIE);
  store.delete(SITE_COOKIE);

  if (!state || !siteId) return null;
  return { state, siteId };
}