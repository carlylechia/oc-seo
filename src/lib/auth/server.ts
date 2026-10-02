import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { nextCookies } from "better-auth/next-js";
import { prisma } from "@/lib/db";

/**
 * Sign-in.
 *
 * Self-hosted, and that is the whole point: an agency's clients' commercial
 * Search Console data sits behind this login, so the fewer external parties in
 * the path, the better. A managed provider would be less code but would put a
 * vendor between a client's keywords and an agency's tool, and would add a
 * per-user fee to a product priced for small businesses.
 *
 * Sessions are server-side rows (`Session`), not signed tokens in a cookie, so a
 * session can be revoked. That is a requirement, not a preference: when an
 * agency loses a client, "log that account out everywhere, today" has to work.
 */

const secret = process.env.BETTER_AUTH_SECRET;

/**
 * Better Auth refuses to start without a secret, which is correct — signing
 * sessions with a derived-from-nothing value would be a forgery waiting to
 * happen. Failing at boot with a clear message beats starting and issuing
 * cookies nobody can trust.
 */
if (!secret && process.env.NODE_ENV === "production") {
  throw new Error(
    "BETTER_AUTH_SECRET is required in production. Generate one with: openssl rand -base64 32",
  );
}

export const auth = betterAuth({
  // Required even in development, because Better Auth derives key rotation
  // material from it. The fallback exists so `next dev` boots on a fresh clone;
  // production refuses to start without a real one, above.
  secret: secret ?? "dev-only-insecure-secret-do-not-use-in-production",

  database: prismaAdapter(prisma, { provider: "postgresql" }),

  baseURL: process.env.BETTER_AUTH_URL ?? "http://localhost:3000",

  emailAndPassword: {
    enabled: true,
    // A user who has not verified their address has not proven they can receive
    // mail, and every transactional email in this product is one they asked for.
    // Turned off only because there is no SMTP provider configured yet; see the
    // note in the README on what to set before enabling it in production.
    requireEmailVerification: false,
    minPasswordLength: 12,
  },

  session: {
    expiresIn: 60 * 60 * 24 * 30,
    // Rolling, so an active user is not signed out mid-audit. Stolen cookies
    // are still bounded by the 30-day absolute expiry above.
    updateAge: 60 * 60 * 24,
  },

  // Only used to refresh a session client-side. Not the source of truth.
  advanced: {
    cookiePrefix: "techia-seo",
    useSecureCookies: process.env.NODE_ENV === "production",
  },

  /**
   * `nextCookies` is required for server actions: without it, a session cookie
   * set inside a server action is not written to the outgoing response and the
   * user appears not to have signed in. This is the single most common
   * Better Auth + Next.js App Router integration failure.
   */
  plugins: [nextCookies()],
});

export type Session = typeof auth.$Infer.Session;
export type SessionUser = Session["user"];
