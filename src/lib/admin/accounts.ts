import { generateRandomString, hashPassword } from "better-auth/crypto";
import { prisma } from "@/lib/db";
import { isSuperadminEmail, superadminEmail, adminRoleFilter } from "@/lib/auth/admin";
import { DEFAULT_PLAN, planEntitlement, type PlanId } from "@/lib/pricing";
import { securityEvent } from "@/lib/security/events";

/**
 * Creating and destroying whole accounts. Superadmin-only, and the only place
 * in the product where a row can be removed by someone who is not its owner.
 *
 * ## Why deleting an account is guarded so hard
 *
 * `Site.ownerId` is `onDelete: Cascade`, and `Site` cascades to `CrawlRun`,
 * `PageSnapshot`, `QueryPerformance`, `TargetKeyword`, `StrategyReport`,
 * `SyncRun`, `Competitor`, `CompetitorSerp`, `KeywordMetric` and
 * `PropertyAccess`. So deleting one `User` row destroys, irreversibly and
 * without a trash can: every site they own, every crawl of it, every stored
 * page snapshot, every Search Console metric row, and every strategy report
 * they ever generated.
 *
 * There is no soft-delete column and no restore path, by design — a soft delete
 * on a table this wide is a second schema to keep correct, and nothing here
 * needs it. The consequence is that deletion needs to be a deliberate,
 * confirmed, audited act rather than a button. Hence: three refusals that make
 * lockout impossible, a typed confirmation, and an explicit inventory of what
 * is about to be destroyed.
 *
 * ## The three refusals
 *
 * 1. **Not the superadmin account.** `SUPERADMIN_EMAIL` is resolved on read, so
 *    deleting it leaves the environment naming an account that does not exist.
 *    If it was also the last admin, there is then no way back through the app.
 * 2. **Not yourself.** Deleting the account you are signed in as, from the
 *    session you are signed in with, is how an operator ends up locked out
 *    mid-task with the confirmation still on screen.
 * 3. **Not the last admin.** Fewer admins than this and nobody can promote
 *    anyone again. One admin left is enough to recover; zero is not.
 */

/** What deleting this account would destroy. Shown before the confirm. */
export interface DeletionInventory {
  email: string;
  name: string;
  plan: string;
  sites: number;
  crawlRuns: number;
  strategyReports: number;
  gscConnections: number;
  pendingRequests: number;
  sessions: number;
  isAdmin: boolean;
  isSuperadmin: boolean;
  /** True when this is the only account that could restore the admin role. */
  isLastAdmin: boolean;
}

export async function describeUserDeletion(userId: string): Promise<DeletionInventory | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      name: true,
      plan: true,
      isAdmin: true,
      _count: {
        select: { sessions: true, upgradeRequests: { where: { status: "pending" } } },
      },
    },
  });
  if (!user) return null;

  // Counted with explicit `count` calls rather than a nested relation
  // aggregate: these numbers are the confirmation text an operator is about to
  // act on, so they need to be obviously correct. `Site.ownerId` is the cascade
  // root, so everything below it is reachable from this one filter.
  const ownedSites = { ownerId: userId };
  const [sites, crawlRuns, strategyReports, gscConnections, adminTotal] = await Promise.all([
    prisma.site.count({ where: ownedSites }),
    prisma.crawlRun.count({ where: { site: ownedSites } }),
    prisma.strategyReport.count({ where: { site: ownedSites } }),
    prisma.propertyAccess.count({ where: { site: ownedSites } }),
    prisma.user.count({ where: adminRoleFilter() }),
  ]);

  return {
    email: user.email,
    name: user.name,
    plan: user.plan,
    sites,
    crawlRuns,
    strategyReports,
    gscConnections,
    pendingRequests: user._count.upgradeRequests,
    sessions: user._count.sessions,
    isAdmin: user.isAdmin,
    isSuperadmin: isSuperadminEmail(user.email),
    // Counted the way the app resolves the role, so this agrees with what the
    // admins screen shows rather than being one short.
    isLastAdmin: adminTotal <= 1 && (user.isAdmin || isSuperadminEmail(user.email)),
  };
}

export type DeleteUserResult =
  | { ok: true; inventory: DeletionInventory }
  | { ok: false; status: number; error: string; inventory?: DeletionInventory };

export async function deleteUser(params: {
  userId: string;
  /** The email the operator typed to confirm. Must match exactly. */
  confirmEmail: string;
  actorEmail: string;
}): Promise<DeleteUserResult> {
  const inventory = await describeUserDeletion(params.userId);
  if (!inventory) {
    return { ok: false, status: 404, error: "No such account." };
  }

  if (inventory.isSuperadmin) {
    return {
      ok: false,
      status: 409,
      error:
        "That is the superadmin account named by SUPERADMIN_EMAIL. It cannot be deleted from here — change the variable first if you really mean to.",
      inventory,
    };
  }

  if (params.actorEmail.toLowerCase() === inventory.email.toLowerCase()) {
    return {
      ok: false,
      status: 409,
      error: "You cannot delete the account you are signed in as.",
      inventory,
    };
  }

  if (inventory.isLastAdmin) {
    return {
      ok: false,
      status: 409,
      error:
        "That is the last admin. Deleting it would leave nobody able to grant the role again.",
      inventory,
    };
  }

  // Exact match, case-insensitively. A prefix or a substring is not a
  // confirmation, and accepting one would make the typed step theatre.
  if (params.confirmEmail.trim().toLowerCase() !== inventory.email.toLowerCase()) {
    return {
      ok: false,
      status: 400,
      error: "The address you typed does not match the account.",
      inventory,
    };
  }

  await prisma.user.delete({ where: { id: params.userId } });

  securityEvent(
    "admin_user_deleted",
    {
      email: inventory.email,
      actor: params.actorEmail,
      sites: inventory.sites,
      crawlRuns: inventory.crawlRuns,
      strategyReports: inventory.strategyReports,
      gscConnections: inventory.gscConnections,
    },
    "warn",
  );

  return { ok: true, inventory };
}

/**
 * Password length for a provisioned account. Longer than the 12-character
 * minimum on purpose: nobody chose this string, it is shown once, and it may be
 * passed to someone else in a message. It is generated, not typed, so it can be
 * long without being unusable.
 */
const GENERATED_PASSWORD_LENGTH = 20;

export type CreateUserResult =
  | { ok: true; user: { id: string; email: string; plan: PlanId }; password: string }
  | { ok: false; status: number; error: string };

export async function createUser(params: {
  email: string;
  name: string;
  plan: PlanId;
  actorEmail: string;
}): Promise<CreateUserResult> {
  const email = params.email.trim().toLowerCase();

  const existing = await prisma.user.findUnique({
    where: { email },
    select: { id: true, email: true },
  });
  if (existing) {
    return {
      ok: false,
      status: 409,
      error: `${email} already has an account. Move their plan instead of creating a second one.`,
    };
  }

  // Ids copied from the real sign-up route, because they are not free choices:
  // Better Auth looks the credential row up by `accountId`, which it sets to the
  // user's own id. Different values here produce an account that cannot sign in.
  const userId = generateRandomString(32);
  const password = generateRandomString(GENERATED_PASSWORD_LENGTH);
  const hashed = await hashPassword(password);

  const user = await prisma.user.create({
    data: {
      id: userId,
      email,
      name: params.name.trim() || email,
      // Not verified. This account has not proved it controls the address, and
      // claiming otherwise would make a later password reset the only way to
      // prove it. Signup verifies by emailed link; email is not configured yet,
      // so this account will need `npm run admin:bootstrap` or a reset once it
      // is. Stated in the UI rather than quietly assumed.
      emailVerified: false,
      ...planEntitlement(params.plan),
      accounts: {
        create: {
          id: generateRandomString(32),
          accountId: userId,
          providerId: "credential",
          password: hashed,
        },
      },
    },
    select: { id: true, email: true, plan: true },
  });

  securityEvent(
    "admin_user_created",
    { email: user.email, plan: user.plan, actor: params.actorEmail },
    "warn",
  );

  // The password is returned exactly once and never stored in plaintext. There
  // is no "resend it" — the operator passes it on, or resets the account later.
  return { ok: true, user, password };
}

/** The configured superadmin address, for copy in error messages. */
export function configuredSuperadmin(): string | null {
  return superadminEmail();
}
