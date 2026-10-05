/**
 * Admin role helpers: superadmin-from-env, isAdmin checks, and the rule that
 * a superadmin may delegate to, and only to, themselves or env.
 *
 * ## Why one superadmin, and why from env
 *
 * An admin who can promote everyone is a management role; an admin who can
 * demote the only other admin is a governance risk — they can turn every
 * tenant admin into a support ticket without recourse. One account outside
 * the database is the anchor: the env email is always a superadmin at read
 * time, so even if every DB `isAdmin` row is lost, someone can get back in.
 * It is the smallest thing that is both durable and auditable.
 */

import { prisma } from "@/lib/db";

export const SUPERADMIN_ENV = "SUPERADMIN_EMAIL";

export function superadminEmail(): string | null {
  const value = process.env[SUPERADMIN_ENV];
  return value && value.trim().length > 0 ? value.trim().toLowerCase() : null;
}

export function isSuperadminEmail(email: string): boolean {
  const env = superadminEmail();
  return env !== null && email.trim().toLowerCase() === env;
}

/** True when this account should see the admin surface. */
export function canAdmin(email: string, isAdmin: boolean): boolean {
  return isSuperadminEmail(email) || isAdmin;
}

/** True only for the one account allowed to create/remove other admins. */
export function isSuperadmin(email: string): boolean {
  return isSuperadminEmail(email);
}

/**
 * The database filter that means "holds the admin role".
 *
 * Counting `isAdmin` on its own is wrong in a way that matters: the superadmin
 * is an admin because of the environment and does not hold the flag, so every
 * count would be one short and the superadmin's own screen would report that
 * there are no admins. Resolve the role the way the app resolves it, in the
 * query.
 *
 * Returns a plain object so callers can pass it straight to `where`. Prisma
 * checks it at compile time; the shape is deliberately boring.
 */
export function adminRoleFilter(): {
  OR: ({ isAdmin: boolean } | { email: string })[];
} {
  const anchor = superadminEmail();
  return anchor
    ? { OR: [{ isAdmin: true }, { email: anchor }] }
    : { OR: [{ isAdmin: true }] };
}

/**
 * Grant an admin flag. Only the superadmin may create other admins; this is
 * the only path that writes it, besides the operator seeding it in Prisma
 * directly. The superadmin's own email is implicitly admin at read time and
 * does not need a DB row to carry the flag.
 */
export async function setAdminFlag(params: {
  email: string;
  admin: boolean;
  performedBySuperadmin: boolean;
}): Promise<{ updated: boolean; reason?: string }> {
  if (!params.performedBySuperadmin) {
    return { updated: false, reason: "Only the superadmin can change admin flags." };
  }
  const target = await prisma.user.findUnique({
    where: { email: params.email },
    select: { id: true, isAdmin: true },
  });
  if (!target) return { updated: false, reason: "No account with that email." };

  // Never let a superadmin action remove their own flag through this path:
  // they are admin by env, and the row flag is just belt-and-braces.
  if (isSuperadminEmail(params.email) && !params.admin) {
    return { updated: false, reason: "The superadmin account is managed by the environment." };
  }
  await prisma.user.update({
    where: { id: target.id },
    data: { isAdmin: params.admin },
  });
  return { updated: true };
}
