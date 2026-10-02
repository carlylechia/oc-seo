import { auth } from "@/lib/auth/server";

/**
 * Better Auth's own endpoint.
 *
 * Handles sign-up, sign-in, sign-out, session read and password reset. Mounted
 * rather than hand-rolled because credential handling — scrypt hashing, session
 * rotation, CSRF on the cookie, timing-safe token comparison — is exactly the
 * code that must not be written from scratch.
 */
// `auth.handler` is a single function, not an object of methods. Exporting it
// under both verbs is what mounts Better Auth at this route — the App Router
// requires named exports, and a catch-all route only ever receives GET or POST.
export { authHandler as GET, authHandler as POST } from "@/lib/auth/handler";
