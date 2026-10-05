import { NextResponse } from "next/server";
import { redirect } from "next/navigation";
import { canAdmin, isSuperadminEmail } from "@/lib/auth/admin";
import { getSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { securityEvent } from "@/lib/security/events";

/**
 * Admin authorisation, in the two shapes the product actually needs.
 *
 * ## The two authorities, plainly separated
 *
 * - `requireAdminUser` / `requireSuperadminUser`: for pages. They redirect,
 *   because the admin surface is only ever navigated to by someone trying to
 *   reach it, and a "not admin" page would do nothing but confirm the route
 *   exists to someone guessing.
 * - `adminApiUser` / `superadminApiUser`: for route handlers. They return 403
 *   JSON and never redirect.
 *
 * ## Why the difference is not cosmetic
 *
 * A `fetch` follows a redirect by default. An API route that answers 307 sends
 * the client to `/signin`, which serves **200 with an HTML body** — so the
 * caller sees `response.ok === true` and reports success for a mutation that
 * never ran. A failed admin action would look like a successful one, and the
 * only symptom would be a plan that did not move. The client controls in
 * `/admin` would have to trust a status code that means nothing, so the guard
 * returns the refusal itself.
 */

export interface AdminUser {
  id: string;
  name: string;
  email: string;
  isAdmin: boolean;
}

export type AdminApiResult =
  | { ok: true; user: AdminUser }
  | { ok: false; response: NextResponse };

/** Resolve the caller, or the reason they may not proceed. Null when absent. */
async function resolveAdmin(): Promise<AdminUser | null> {
  const session = await getSession();
  if (!session) return null;

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { id: true, name: true, email: true, isAdmin: true },
  });
  if (!user || !canAdmin(user.email, user.isAdmin)) return null;
  return user;
}

const notAdmin = (route: string, email: string | null, level: "info" | "warn"): NextResponse => {
  // Refusals on a privilege surface are the interesting event, not the
  // successes: a burst of these from a signed-in non-admin is what a hijacked
  // session probing for a way in looks like, and there is nothing else in the
  // logs that would show it.
  securityEvent("auth_denied", { surface: "admin", route, email }, level);
  return NextResponse.json({ error: "Not permitted." }, { status: 403 });
};

const notSignedIn = (): NextResponse =>
  NextResponse.json({ error: "Not signed in." }, { status: 401 });

/** For route handlers. `ok: true` carries the row; `ok: false` carries the reply. */
export async function adminApiUser(route: string): Promise<AdminApiResult> {
  const user = await resolveAdmin();
  if (user) return { ok: true, user };

  const session = await getSession();
  if (!session) return { ok: false, response: notSignedIn() };
  return { ok: false, response: notAdmin(route, session.user.email, "warn") };
}

/** As `adminApiUser`, and additionally the env-anchored superadmin. */
export async function superadminApiUser(route: string): Promise<AdminApiResult> {
  const result = await adminApiUser(route);
  if (!result.ok) return result;
  // An admin reaching for delegation is not an attack — it is an admin who has
  // not been told they cannot do this. Logged at info, not warn, so the
  // escalation still means something.
  if (!isSuperadminEmail(result.user.email)) {
    return { ok: false, response: notAdmin(route, result.user.email, "info") };
  }
  return result;
}

/** For pages. Redirects instead of returning a status. */
export async function requireAdminUser(): Promise<AdminUser> {
  const session = await getSession();
  if (!session) redirect("/signin?next=/admin");
  const user = await resolveAdmin();
  if (!user) redirect("/app");
  return user;
}

export async function requireSuperadminUser(): Promise<AdminUser> {
  const user = await requireAdminUser();
  if (!isSuperadminEmail(user.email)) redirect("/admin");
  return user;
}
