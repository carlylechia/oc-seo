import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

/**
 * Edge security baseline: headers on every response, CSRF expectations on
 * mutations, and cache discipline on APIs.
 *
 * ## What lives here and what does not
 *
 * Headers and origin expectations are cheap, stateless, and apply uniformly
 * — exactly what middleware is for. Authentication, ownership and quotas
 * stay in the route handlers, where the database is reachable: middleware
 * cannot see the session cheaply, so it must never be the authorisation
 * layer. Nothing here decides *who* may do *what*;
 *
 * (Named `proxy.ts`, not `middleware.ts`: the middleware file convention is
 * deprecated as of this Next.js version.) it decides what shape a
 * request must have before the route spends any real work on it.
 *
 * ## CSRF model
 *
 * Mutations under `/api` (except Better Auth's own endpoints, which enforce
 * their own origin checks against `BETTER_AUTH_URL`) must come from our
 * origin *when the browser tells us where they came from*. Absent headers
 * (curl, server-to-server) pass: blocking those would break legitimate
 * non-browser clients, and a missing Origin carries no authority either way.
 * Present-but-foreign Origin/Referer, or an explicit cross-site fetch
 * metadata header, fails closed with 403.
 *
 * The OAuth callback is a GET and untouched. Top-level navigations carry
 * `Sec-Fetch-Site: none`, and the GSC flow depends on them.
 */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (
    request.method !== "GET" &&
    request.method !== "HEAD" &&
    pathname.startsWith("/api/") &&
    !pathname.startsWith("/api/auth/")
  ) {
    const host =
      request.headers.get("host") ?? request.nextUrl.host;
    const sameOrigin = (value: string | null): boolean => {
      if (!value) return true;
      try {
        return new URL(value).host === host;
      } catch {
        // Unparseable Origin/Referer (including the opaque "null" of
        // sandboxed contexts) is not same-origin by definition.
        return false;
      }
    };

    const fetchSite = request.headers.get("sec-fetch-site");
    if (
      !sameOrigin(request.headers.get("origin")) ||
      !sameOrigin(request.headers.get("referer")) ||
      fetchSite === "cross-site"
    ) {
      return NextResponse.json(
        { error: "Cross-origin requests are not allowed." },
        { status: 403 },
      );
    }
  }

  const response = NextResponse.next();

  response.headers.set(
    "Strict-Transport-Security",
    "max-age=31536000; includeSubDomains",
  );
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  // Nothing in the product is framed anywhere: no embeds, no previews, no
  // partner iframes. DENY, not SAMEORIGIN, so a future misconfiguration
  // cannot quietly reframe authenticated pages.
  response.headers.set("X-Frame-Options", "DENY");
  response.headers.set(
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=()",
  );
  // Full-page OAuth navigations must keep working; popups are not used.
  response.headers.set(
    "Cross-Origin-Opener-Policy",
    "same-origin-allow-popups",
  );
  // Report-only first: the policy below is strict, and a reporting pass
  // shows what a real enforcement would break before it breaks users. The
  // goal is `Content-Security-Policy` enforced; this header is the evidence
  // gathering for that change, documented in PRODUCTION-SECURITY.md.
  response.headers.set(
    "Content-Security-Policy-Report-Only",
    "default-src 'self'; " +
      "script-src 'self'; " +
      "style-src 'self' 'unsafe-inline'; " +
      "img-src 'self' data:; " +
      "font-src 'self' data:; " +
      "connect-src 'self'; " +
      "frame-src 'none'; " +
      "object-src 'none'; " +
      "base-uri 'self'; " +
      "form-action 'self'; " +
      "frame-ancestors 'none'",
  );

  // Authenticated JSON must never sit in a shared cache. Every API route is
  // already `force-dynamic`, but cache headers are the belt to that
  // suspender: a CDN in front that someone enables later reads these, not
  // the framework's render model.
  if (pathname.startsWith("/api/")) {
    response.headers.set("Cache-Control", "private, no-store");
  }

  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg).*)"],
};
