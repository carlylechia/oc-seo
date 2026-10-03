import { getAuth } from "@/lib/auth/server";

/**
 * Better Auth's request handler.
 *
 * A wrapper function rather than the handler itself, because the handler lives
 * on the lazily-built auth instance: `auth.handler` cannot be read at module
 * scope without constructing the instance, and constructing the instance at
 * module scope is what broke preview builds (see `lib/auth/server.ts`). The
 * App Router calls this per request, which is exactly when the instance is
 * allowed to exist.
 *
 * Better Auth's own `auth.handler` is a single function rather than a
 * `{ GET, POST }` object, so the route module mounts this one under both
 * verbs — the App Router requires named exports, and a catch-all route only
 * ever receives GET or POST.
 */
export async function authHandler(request: Request): Promise<Response> {
  return getAuth().handler(request);
}
