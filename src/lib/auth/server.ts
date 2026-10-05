import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { nextCookies } from "better-auth/next-js";
import { prisma } from "@/lib/db";
import { sendEmail } from "@/lib/email/provider";
import { buildPasswordReset } from "@/lib/email/password-reset";
import { TRIAL_DAYS } from "@/lib/pricing";
import { betterAuthRateLimitStorage } from "@/lib/security/rate-limit";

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

/**
 * Build the Better Auth instance. Called once per process, on first use —
 * never at module scope.
 *
 * ## Why lazy
 *
 * This module used to call `betterAuth(...)` at the top level and throw when
 * `BETTER_AUTH_SECRET` was absent in production. That is the correct behaviour
 * for a *running server*, and the wrong behaviour for a *build*: `next build`
 * evaluates every route module to collect its config, with `NODE_ENV`
 * hardcoded to `production`, so a preview build without secrets died at import
 * time with `Failed to collect page data for /api/auth/[...all]` — before a
 * single request was ever served.
 *
 * Constructing on first use moves the failure to where it belongs. A build
 * imports this module to learn the route's shape and never calls `getAuth()`,
 * so it passes. A running server calls it on the first sign-in, session read
 * or auth API hit, and still refuses to start signing cookies without a real
 * secret. The guard did not move; only the moment it runs did — from "whenever
 * the module is imported" to "whenever auth is actually used".
 *
 * ## Why a process-wide singleton and not per-request
 *
 * Better Auth holds key-rotation material derived from the secret. Rebuilding
 * it per request would work but would re-derive that material on every hit;
 * caching the instance is what the library's own Next.js integration does.
 */
function createAuth() {
  const secret = process.env.BETTER_AUTH_SECRET;

  /**
   * Better Auth refuses to start without a secret, which is correct — signing
   * sessions with a derived-from-nothing value would be a forgery waiting to
   * happen. Failing on first use with a clear message beats starting and
   * issuing cookies nobody can trust.
   */
  if (!secret && process.env.NODE_ENV === "production") {
    throw new Error(
      "BETTER_AUTH_SECRET is required in production. Generate one with: openssl rand -base64 32",
    );
  }

  return betterAuth({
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

      /**
       * Password reset.
       *
       * Without this callback Better Auth refuses `/request-password-reset`
       * outright with `RESET_PASSWORD_DISABLED` — it will not mint a token it has
       * no way to deliver, which is the correct default.
       *
       * Two things worth noting about how this is wired:
       *
       * **Enumeration is already handled upstream.** `/request-password-reset`
       * returns the same `{ status: true }` and the same message whether or not
       * the address exists, and pads the unknown-address path with a dummy token
       * generation and database lookup to blunt timing analysis. So the UI can
       * honestly say "if that address has an account, we've sent a link" — and it
       * is true.
       *
       * **A send failure here is hidden from the response**, deliberately, and
       * that is now the only place it is hidden. If Resend is unconfigured or
       * rejects the message, `sendEmail` returns `{ ok: false }` and writes an
       * `EmailDelivery` row carrying the reason — so `/admin/email` shows
       * exactly which customer is waiting on a reset link that never left.
       *
       * The customer still hears nothing, and that is right: the endpoint has
       * already returned success by then, and saying "we could not send your
       * reset email" is itself an account-existence oracle. The operator's
       * console is the honest place for it, and now there is one.
       */
      async sendResetPassword({ user, url }) {
        const result = await sendEmail(
          buildPasswordReset({
            to: user.email,
            name: user.name ?? "",
            url,
          }),
          "password_reset",
          // Linked to the account, so "I never got the link" is one filtered
          // query in the console rather than a guess.
          { userId: user.id },
        );

        if (!result.ok) {
          console.error(
            `[auth] password reset email not delivered to ${user.email}: ${result.reason}`,
          );
        }
      },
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
     * Credential endpoints behind shared, database-backed throttling.
     *
     * Better Auth ships real per-IP rules (tight defaults on sign-in and
     * password reset) on top of a memory store — correct rules, useless
     * storage on serverless. `customStorage` keeps their rules and swaps the
     * backend for the `RateLimit` table, the same store the app routes use.
     * The custom rules below are deliberately boring: sign-in tolerates
     * typos, signup and reset tolerate almost nothing, because a patient
     * prober with a password list is the exact threat these exist for.
     */
    rateLimit: {
      enabled: true,
      window: 60,
      max: 100,
      customStorage: betterAuthRateLimitStorage,
      customRules: {
        "/sign-in/email": { window: 900, max: 10 },
        "/sign-up/email": { window: 3600, max: 10 },
        "/request-password-reset": { window: 3600, max: 5 },
        "/reset-password": { window: 3600, max: 10 },
      },
    },

    /**
     * `nextCookies` is required for server actions: without it, a session cookie
     * set inside a server action is not written to the outgoing response and the
     * user appears not to have signed in. This is the single most common
     * Better Auth + Next.js App Router integration failure.
     */
    plugins: [nextCookies()],

    databaseHooks: {
      user: {
        create: {
          /**
           * Stamp the trial clock on every new account.
           *
           * An `after` hook with a direct update rather than a `before` hook
           * injecting the date: `before` data must match Better Auth's declared
           * user fields, and `trialEndsAt` is ours, not theirs — smuggling it
           * through would depend on the library passing unknown keys to the
           * adapter, which is exactly the kind of silent behaviour this file
           * avoids relying on. A targeted update cannot be silently dropped.
           *
           * Failure here must not fail the signup: the display layer falls
           * back to account creation plus `TRIAL_DAYS` (see `trialStatus`), so
           * a missed stamp degrades to the same date, not to a broken account.
           */
          after: async (user) => {
            try {
              await prisma.user.update({
                where: { id: user.id },
                data: {
                  trialEndsAt: new Date(
                    Date.now() + TRIAL_DAYS * 24 * 60 * 60 * 1000,
                  ),
                },
              });
            } catch (error) {
              console.error(
                `[auth] could not stamp trialEndsAt for ${user.id}:`,
                error,
              );
            }
          },
        },
      },
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;

let cached: Auth | null = null;

/** The process-wide auth instance, built on first use. See `createAuth`. */
export function getAuth(): Auth {
  cached ??= createAuth();
  return cached;
}

/**
 * Whether signing sessions is possible in this environment.
 *
 * True when a secret is set, or outside production (where the dev fallback
 * applies). Session *reads* use this to degrade to "signed out" instead of
 * throwing: the marketing homepage prerenders statically and reads the session
 * to pick "Sign in" vs "Dashboard", so a preview build with no secrets must
 * render the signed-out variant rather than fail the build. Nothing
 * tenant-specific is ever served on that path — every gate downstream of a
 * null session denies (401, redirect, empty list) — and any actual auth
 * *operation* still goes through `getAuth()` and throws without a secret.
 */
export function isAuthConfigured(): boolean {
  return Boolean(process.env.BETTER_AUTH_SECRET) || process.env.NODE_ENV !== "production";
}

/** For tests only: drop the cached instance so the next `getAuth()` rebuilds. */
export function resetAuthForTests(): void {
  cached = null;
}

export type Session = Auth["$Infer"]["Session"];
export type SessionUser = Session["user"];
