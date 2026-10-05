/**
 * Grant or revoke the admin role directly in the database.
 *
 * Usage:
 *   npm run admin:set -- user@example.com on
 *   npm run admin:set -- user@example.com off
 *
 * The admin console at `/admin/admins` is the normal way to do this — the
 * superadmin clicks "Make admin" and it takes effect on the next page load.
 * This script exists for the two cases the console cannot cover:
 *
 * - Bootstrapping. There has to be a first admin, and the only account that is
 *   an admin without a database row is the one named by `SUPERADMIN_EMAIL`.
 *   If that address is not reachable, this is how you recover.
 * - Removing yourself. An admin cannot demote themselves in the console (they
 *   would lock themselves out mid-session with no other admin to restore
 *   them); from a terminal, the mistake is one command to undo.
 *
 * Rules, enforced here rather than trusted to the operator's memory:
 *
 * - The account must exist. Granting admin to an email nobody has signed up
 *   with creates a role with no login, which reads in the console as a real
 *   admin and is not one.
 * - `SUPERADMIN_EMAIL` cannot be revoked here, for the same reason it cannot be
 *   revoked in the console: the environment is authoritative for that account,
 *   so clearing the row would hide who the anchor is without changing what
 *   they can do.
 * - The role is printed either way. A silent role change is the one kind of
 *   privilege change nobody can audit afterwards.
 */

import { prisma } from "../src/lib/db";
import { SUPERADMIN_ENV, isSuperadminEmail, superadminEmail } from "../src/lib/auth/admin";

function usage(): never {
  console.error("Usage: npm run admin:set -- <email> <on|off>");
  process.exit(1);
}

async function main() {
  const [email, flag] = process.argv.slice(2);
  if (!email || !flag) usage();

  const normalised = email.trim().toLowerCase();
  const admin = flag === "on" ? true : flag === "off" ? false : null;
  if (admin === null) {
    console.error(`Expected "on" or "off", got: ${flag}.`);
    process.exit(1);
  }

  const user = await prisma.user.findUnique({
    where: { email: normalised },
    select: { id: true, name: true, email: true, isAdmin: true },
  });
  if (!user) {
    console.error(`No account for: ${normalised}.`);
    console.error("The role is granted to an existing account — sign them up first.");
    process.exit(1);
  }

  if (!admin && isSuperadminEmail(normalised)) {
    console.error(`${normalised} is the superadmin named by ${SUPERADMIN_ENV}.`);
    console.error("That account is an admin on read; clearing the row would only hide it.");
    process.exit(1);
  }

  if (user.isAdmin === admin) {
    console.log(`${user.email} is already ${admin ? "an admin" : "not an admin"}. Nothing changed.`);
    return;
  }

  const updated = await prisma.user.update({
    where: { id: user.id },
    data: { isAdmin: admin },
    select: { email: true, isAdmin: true },
  });

  const anchor = superadminEmail();
  console.log(`${user.name || user.email} <${user.email}>`);
  console.log(`  isAdmin: ${user.isAdmin} -> ${updated.isAdmin}`);
  if (anchor) {
    console.log(`  superadmin (${SUPERADMIN_ENV}): ${anchor}`);
  } else {
    console.log(`  warning: ${SUPERADMIN_ENV} is unset, so no account is superadmin.`);
  }
}

main()
  .catch((error) => {
    console.error("admin:set failed:", error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
