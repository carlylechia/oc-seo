import type { Metadata } from "next";
import Link from "next/link";
import { requireAdminUser } from "@/lib/auth/admin-guard";
import { prisma } from "@/lib/db";
import { PLANS } from "@/lib/pricing";
import { isSuperadminEmail } from "@/lib/auth/admin";
import { PlanEditor } from "./plan-editor";

/**
 * Every account that exists in the database, with a one-control plan change.
 *
 * The list is the whole record: the plan, when the trial runs out, how many
 * sites the account holds, and which roles it carries. The select that performs
 * the change is fed from `PLANS`, so the tiers on screen are the tiers the code
 * enforces and the tiers the pricing page advertises — one list, no fourth
 * place to add a plan by hand.
 *
 * Two hundred rows is a deliberate, stated cap rather than a silent one: a
 * support agent at this size is reading the list, not paginating a directory.
 * If the account count ever reaches it, the honest fix is search and paging,
 * which is a feature with its own tests, not a `take: 20000`.
 */

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Users",
  robots: { index: false, follow: false },
};

const MAX_ROWS = 200;

function formatDays(date: Date | null): string {
  if (!date) return "—";
  const days = Math.round((date.getTime() - Date.now()) / 86_400_000);
  if (days < 0) return "ended";
  if (days === 0) return "ends today";
  return `${days}d left`;
}

export default async function AdminUsersPage() {
  await requireAdminUser();

  const [users, total] = await Promise.all([
    prisma.user.findMany({
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        email: true,
        plan: true,
        trialEndsAt: true,
        createdAt: true,
        isAdmin: true,
        isOperator: true,
        _count: { select: { sites: true } },
      },
      take: MAX_ROWS,
    }),
    prisma.user.count(),
  ]);

  const shown = users.length;

  // Counted the way the app resolves the role, not the way the column stores
  // it: the superadmin is an admin without holding the flag, so counting
  // `isAdmin` alone would report "0 admins" on a screen the superadmin is
  // looking at, which is the number they most need to be able to trust.
  const adminsInView = users.filter((u) => u.isAdmin || isSuperadminEmail(u.email)).length;

  return (
    <div>
      <div className="page-head">
        <p className="section-label">Admin · users</p>
        <h2>Every account</h2>
        <p className="muted small">
          {total === 1 ? "1 account." : `${total} accounts.`}{" "}
          {total > shown ? `Showing the ${shown} most recent.` : ""} The plan menu
          moves an account; the flags column shows who holds which role — admin
          from this screen, superadmin from the environment.
        </p>
      </div>

      <div className="admin-summary">
        <span className="badge badge-warn">{total} accounts</span>
        <span className="badge badge-muted">{adminsInView} admins in view</span>
        <span className="badge badge-muted">
          {users.filter((u) => u.trialEndsAt && u.plan === "trial").length} trials with an
          end date
        </span>
      </div>

      <div className="card table-card">
        <table className="sites">
          <caption className="visually-hidden">
            Accounts, their plan, trial end date, site count and roles.
          </caption>
          <thead>
            <tr>
              <th scope="col">Email</th>
              <th scope="col">Plan</th>
              <th scope="col">Trial</th>
              <th scope="col">Sites</th>
              <th scope="col">Role</th>
              <th scope="col">Joined</th>
            </tr>
          </thead>
          <tbody>
            {users.map((user) => (
              <tr key={user.id}>
                <td className="mono small">{user.email}</td>
                <td>
                  <PlanEditor
                    userId={user.id}
                    userEmail={user.email}
                    currentPlan={user.plan}
                    plans={PLANS.map((p) => ({ id: p.id, name: p.name }))}
                  />
                </td>
                <td>{formatDays(user.trialEndsAt)}</td>
                <td className="mono small">{user._count.sites}</td>
                <td>
                  {user.isAdmin ? <span className="badge badge-warn">admin</span> : null}
                  {user.isOperator ? (
                    <span className="badge badge-muted">operator</span>
                  ) : null}
                  {!user.isAdmin && !user.isOperator ? (
                    <span className="muted small">—</span>
                  ) : null}
                </td>
                <td className="mono small muted">{user.createdAt.toLocaleDateString("en-GB")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="muted small" style={{ marginTop: 12 }}>
        Moving an account to Trial restarts the trial clock. Moving it to a paid
        tier clears the trial date. To grant the admin role itself, use{" "}
        <Link href="/admin/admins">Admins</Link> — that screen is superadmin-only.
      </p>
    </div>
  );
}
