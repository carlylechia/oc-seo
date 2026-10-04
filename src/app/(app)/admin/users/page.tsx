import type { Metadata } from "next";
import Link from "next/link";
import { requireAdminUser } from "@/lib/auth/admin-guard";
import { prisma } from "@/lib/db";
import { PLANS } from "@/lib/pricing";
import { adminRoleFilter, isSuperadminEmail } from "@/lib/auth/admin";
import { describeUserDeletion } from "@/lib/admin/accounts";
import { PlanEditor } from "./plan-editor";
import { CreateUserForm } from "./create-user-form";
import { DeleteUserButton } from "./delete-user-button";

/**
 * Every account that exists in the database, with a one-control plan change.
 *
 * The list is the whole record: the plan, when the trial runs out, how many
 * sites the account holds, and which roles it carries. The select that performs
 * the change is fed from `PLANS`, so the tiers on screen are the tiers the code
 * enforces and the tiers the pricing page advertises — one list, no fourth
 * place to add a plan by hand.
 *
 * Creating and deleting accounts is **superadmin only** and the two controls
 * are simply not rendered for an ordinary admin. Hiding a control the server
 * would refuse is the wrong fix on its own — the refusal is real and tested —
 * but rendering a "Create an account" button that always 403s is just a worse
 * interface than not having it.
 *
 * The page header is the honest place for the cap: two hundred rows is a stated
 * limit rather than a silent one, and the count is live so it cannot drift from
 * what is on screen.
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
  const me = await requireAdminUser();
  const superadmin = isSuperadminEmail(me.email);

  const [users, total, adminTotal] = await Promise.all([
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
    prisma.user.count({ where: adminRoleFilter() }),
  ]);

  // The delete control needs to know, per row, whether this account is the last
  // admin — otherwise it cannot explain itself before the click. One inventory
  // per row would be a query each; the flag only matters for admins, so it is
  // resolved once for the whole table.
  const inventories = superadmin
    ? await Promise.all(users.map((u) => describeUserDeletion(u.id)))
    : [];
  const inventoryFor = new Map(
    inventories.filter((i): i is NonNullable<typeof i> => i !== null).map((i) => [i.email, i]),
  );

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

      {superadmin ? (
        <div className="admin-create-wrap">
          <CreateUserForm plans={PLANS.map((p) => ({ id: p.id, name: p.name }))} />
        </div>
      ) : null}

      <div className="card table-card">
        <table className="sites">
          <caption className="visually-hidden">
            Accounts, their plan, trial end date, site count, roles and — for the
            superadmin — a delete control.
          </caption>
          <thead>
            <tr>
              <th scope="col">Email</th>
              <th scope="col">Plan</th>
              <th scope="col">Trial</th>
              <th scope="col">Sites</th>
              <th scope="col">Role</th>
              <th scope="col">Joined</th>
              {superadmin ? <th scope="col">Account</th> : null}
            </tr>
          </thead>
          <tbody>
            {users.map((user) => {
              const inventory = inventoryFor.get(user.email);
              return (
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
                    {user.isAdmin || isSuperadminEmail(user.email) ? (
                      <span className="badge badge-warn">
                        {isSuperadminEmail(user.email) ? "superadmin" : "admin"}
                      </span>
                    ) : null}
                    {user.isOperator ? (
                      <span className="badge badge-muted">operator</span>
                    ) : null}
                    {!user.isAdmin &&
                    !user.isOperator &&
                    !isSuperadminEmail(user.email) ? (
                      <span className="muted small">—</span>
                    ) : null}
                  </td>
                  <td className="mono small muted">
                    {user.createdAt.toLocaleDateString("en-GB")}
                  </td>
                  {superadmin ? (
                    <td>
                      <DeleteUserButton
                        userId={user.id}
                        email={user.email}
                        isSelf={user.email === me.email}
                        isSuperadmin={inventory?.isSuperadmin ?? false}
                        isLastAdmin={
                          inventory?.isLastAdmin ??
                          (adminTotal <= 1 && Boolean(user.isAdmin))
                        }
                      />
                    </td>
                  ) : null}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <p className="muted small" style={{ marginTop: 12 }}>
        Moving an account to Trial restarts the trial clock. Moving it to a paid
        tier clears the trial date. To grant the admin role itself, use{" "}
        <Link href="/admin/admins">Admins</Link> — that screen is superadmin-only.
      </p>

      {superadmin ? (
        <p className="muted small" style={{ marginTop: 8 }}>
          Deleting an account destroys its sites and everything under them,
          including crawls and Search Console data, with no restore. Three
          accounts are refused outright: the superadmin named by{" "}
          <code>SUPERADMIN_EMAIL</code>, the account you are signed in as, and
          the last admin. Their Google account rows are left in place — keyed by
          the Google address, not the user — so re-linking works if the same
          person connects again.
        </p>
      ) : null}
    </div>
  );
}
