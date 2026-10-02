import { NextResponse } from "next/server";
import { getSession, isOperator } from "@/lib/auth/session";

/**
 * Guards for JSON API routes.
 *
 * ## Why this file exists
 *
 * During a UI audit, seven API routes were found with **no authentication check
 * at all** — no session, and no owner scoping on the site they read:
 *
 * | Route | Unauthenticated effect |
 * | --- | --- |
 * | `GET /api/gsc/properties?mode=accounts` | Lists **every connected Google account**: id, email, last error. Needs no id. |
 * | `PUT /api/gsc/properties` | Given any `accountId`, dumps that account's entire Search Console property list — an agency's whole client portfolio. |
 * | `GET /api/gsc/properties?siteId=` | Connected account email, property URL, last sync, last error, plus a fresh OAuth URL for that site. |
 * | `GET /api/strategy?siteId=` | Another tenant's AI strategy report: keyword opportunities, competitor analysis, CTR gaps. |
 * | `POST /api/consent` | Grant or withdraw **AI consent on another tenant's site**, forcing their client's commercial data through an AI provider they declined. |
 * | `POST /api/gsc/disconnect` | Deletes another tenant's Search Console connection. Destructive. |
 * | `POST /api/gsc/sync` | Triggers a sync on any site, spending Google quota on someone else's property. |
 * | `GET /api/audits/[id]` | Any crawl's findings. |
 *
 * `siteId` is a cuid and not trivially guessable, but that is not a defence:
 * `mode=accounts` requires no id whatsoever, and the `accountId` it returns is
 * exactly what the property-dumping endpoint consumes. The chain is two
 * unauthenticated requests.
 *
 * The page routes were all correctly scoped — `loadOwnedSite` did its job. These
 * handlers simply never called it, and nothing had tested them without a
 * session, so the gap was invisible.
 *
 * ## The lesson
 *
 * There is no middleware and no route-level default, so **authorisation is
 * opt-in and therefore easy to forget**. Every new route must call one of these
 * explicitly. The regression test `api-routes-require-auth.test.ts` now walks the
 * route tree and fails if a handler under `/api` reads a site without one, so
 * this cannot quietly come back.
 */

/** The signed-in user id, or null. Use as the first line of any route. */
export async function apiUserId(): Promise<string | null> {
  const session = await getSession();
  return session?.user.id ?? null;
}

/**
 * The signed-in user id, or a 401 response.
 *
 * Returns a `NextResponse` on failure so a handler can `return` it directly:
 * `const user = await requireApiUser(); if (user instanceof NextResponse) return user;`
 */
export async function requireApiUser(): Promise<{ userId: string } | NextResponse> {
  const userId = await apiUserId();
  if (!userId) {
    return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  }
  return { userId };
}

/** 403 for a site the caller does not own. */
export function forbidden(): NextResponse {
  return NextResponse.json({ error: "Not found." }, { status: 404 });
}

/**
 * True when the caller owns the site, or is the operator.
 *
 * For routes that need the site row rather than a scoped read. Prefer
 * `loadOwnedSite`, which fetches and scopes in one query.
 */
export async function ownsSite(siteId: string, userId: string): Promise<boolean> {
  if (await isOperator()) return true;
  const { prisma } = await import("@/lib/db");
  const row = await prisma.site.findFirst({
    where: { id: siteId, ownerId: userId },
    select: { id: true },
  });
  return row !== null;
}