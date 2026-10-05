import type { Metadata } from "next";
import Link from "next/link";
import { requireSuperadminUser } from "@/lib/auth/admin-guard";
import { prisma } from "@/lib/db";
import { SUPERADMIN_ENV, adminRoleFilter, isSuperadminEmail } from "@/lib/auth/admin";
import { AdminFlagToggle } from "./admin-flag-toggle";

/**
 * Superadmin only. One list, one power: add or remove another admin.
 *
 * ## What is deliberately not editable here
 *
 * The superadmin row has no toggle. That account is an admin because
 * `SUPERADMIN_EMAIL` names it, on every read, so clearing the database flag
 * would change nothing about what it can do while making the screen claim it
 * is not an admin. A control that cannot do what it says is worse than no
 * control, so the row states the anchor instead of offering a switch.
 *
 * ## What this screen is for
 *
 * Recovering from a mistaken grant, and onboarding a colleague. Both are
 * deliberate acts, so the list is everyone — an admin looking at a list of
 * admins cannot tell who was demoted last week.
 */

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Admins",
  robots: { index: false, follow: false },
};

const MAX_ROWS = 200;

export default async function AdminsPage() {
  const me = await requireSuperadminUser();

  // No "is a superadmin configured?" branch here, and deliberately so: this
  // page is only reachable by the superadmin, so `SUPERADMIN_EMAIL` is
  // necessarily set and non-empty by the time it renders. A notice that can
  // never appear is worse than no notice.
  const [users, total, adminCount] = await Promise.all([
    prisma.user.findMany({
      orderBy: [{ isAdmin: "desc" }, { createdAt: "desc" }],
      select: { id: true, name: true, email: true, isAdmin: true },
      take: MAX_ROWS,
    }),
    prisma.user.count(),
    prisma.user.count({ where: adminRoleFilter() }),
  ]);

  return (
    <div>
      <div className="page-head">
        <p className="section-label">Admin · admins</p>
        <h2>Who may administer the product</h2>
        <p className="muted small">
          Admins can move plans, close upgrade requests and read the site list.
          Only the superadmin can change who else holds that power — there is no
          signup checkbox, no self-service promotion, and no public endpoint
          that can grant the role.
        </p>
      </div>

      <div className="admin-summary">
        <span className="badge badge-warn">{adminCount} admins</span>
        <span className="badge badge-muted">{total} accounts</span>
        <span className="badge badge-muted">superadmin: {me.email}</span>
      </div>

      <div className="card table-card">
        <table className="sites">
          <caption className="visually-hidden">
            Accounts, and whether each holds the admin role.
          </caption>
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">Email</th>
              <th scope="col">Role</th>
              <th scope="col">Admin</th>
            </tr>
          </thead>
          <tbody>
            {users.map((user) => {
              const superadmin = isSuperadminEmail(user.email);
              const isSelf = user.email === me.email;
              return (
                <tr key={user.id}>
                  <td>
                    {user.name || "—"}{" "}
                    {isSelf ? <span className="muted small">(you)</span> : null}
                  </td>
                  <td className="mono small">{user.email}</td>
                  <td>
                    {superadmin ? (
                      <span className="badge badge-warn">superadmin</span>
                    ) : user.isAdmin ? (
                      <span className="badge badge-warn">admin</span>
                    ) : (
                      <span className="muted small">customer</span>
                    )}
                  </td>
                  <td>
                    {superadmin ? (
                      <span className="muted small">
                        Anchored by {SUPERADMIN_ENV}
                      </span>
                    ) : (
                      <AdminFlagToggle email={user.email} current={user.isAdmin} />
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <p className="muted small" style={{ marginTop: 12 }}>
        Removing your own admin flag here is possible, and leaves you with this
        screen only. If the last admin is removed, restore access with{" "}
        <code>npm run admin:set -- &lt;email&gt; on</code>.{" "}
        <Link href="/admin">Back to admin overview</Link>.
      </p>
    </div>
  );
}
