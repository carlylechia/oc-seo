import { auth } from "@/lib/auth/server";

/**
 * Better Auth's request handler.
 *
 * Exported separately so the route module can name its exports, which the App
 * Router requires. Better Auth's own `auth.handler` is a single function rather
 * than a `{ GET, POST }` object, so destructuring it produces two `undefined`s.
 */
export const authHandler = auth.handler;
