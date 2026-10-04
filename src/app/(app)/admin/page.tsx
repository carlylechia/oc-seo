import type { Metadata } from "next";
import Link from "next/link";
import { requireAdminUser } from "@/lib/auth/admin-guard";
import { prisma } from "@/lib/db";
import { SUPERADMIN_ENV, adminRoleFilter, isSuperadminEmail } from "@/lib/auth/admin";
import { emailReadiness } from "@/lib/email/readiness";

/**
 * Admin overview.
 *
 * Four numbers, then three places to act. The numbers are the questions an
 * operator opens this screen to answer — how many accounts, how many trials
 * are about to lapse, how many sites are attached to which tenant, and how many
 * people are asking to pay — and every one of them is a live query, so none of
 * them can go stale between sessions.
 *
 * Authentication is one `requireAdminUser` call at the top. Every page under
 * `/admin` repeats it rather than trusting a parent layout: a layout check is
 * one refactor away from being skipped, and this surface can move plans.
 */

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Admin",
  robots: { index: false, follow: false },
};

const inDays = (n: number) => new Date(Date.now() + n * 86_400_000);

export default async function AdminPage() {
  const me = await requireAdminUser();
  const superadmin = isSuperadminEmail(me.email);

  const [accounts, pending, expiringTrials, sites, admins, unowned, email] =
    await Promise.all([
    prisma.user.count(),
    prisma.upgradeRequest.count({ where: { status: "pending" } }),
    prisma.user.count({
      where: { plan: "trial", trialEndsAt: { lte: inDays(7), gte: new Date() } },
    }),
    prisma.site.count(),
    prisma.user.count({ where: adminRoleFilter() }),
    prisma.site.count({ where: { ownerId: null } }),
    (async () => {
      // The one health figure an operator most needs before answering "did my
      // email go out?" — so it is on the overview rather than one click away.
      const readiness = emailReadiness();
      const [failed, last24h] = await Promise.all([
        prisma.emailDelivery.count({ where: { status: "failed" } }),
        prisma.emailDelivery.count({
          where: { createdAt: { gte: new Date(Date.now() - 86_400_000) } },
        }),
      ]);
      return { sending: readiness.sending, from: readiness.from, failed, last24h };
    })(),
  ]);

  return (
    <div>
      <div className="page-head">
        <p className="section-label">Operations</p>
        <h2>Admin</h2>
        <p className="muted small">
          Signed in as <span className="mono">{me.email}</span>
          {superadmin ? " — superadmin." : " — admin."} Every figure below is read
          live from the database.
        </p>
      </div>

      <div className="overview-grid">
        <Stat label="Accounts" value={accounts} href="/admin/users" note="Every customer and trial." />
        <Stat
          label="Waiting to upgrade"
          value={pending}
          href="/admin/requests"
          note="Requests a customer sent from their profile."
          tone={pending > 0 ? "is-warn" : undefined}
        />
        <Stat
          label="Trials ending within 7 days"
          value={expiringTrials}
          href="/admin/users"
          note="The accounts most likely to need a conversation."
        />
        <Stat label="Sites" value={sites} href="/admin/sites" note="Across all tenants." />
        <Stat
          label="Email failures"
          value={email.failed}
          href="/admin/email"
          note={email.sending ? "All time. Open the console to retry." : "Email is not sending — password reset is affected."}
          tone={email.failed > 0 ? "is-warn" : undefined}
        />
      </div>

      <div className="admin-panels">
        <AdminPanel
          href="/admin/users"
          title="Users and plans"
          body={`${accounts} accounts, ${admins} of them admins. Move a plan in one control; the tiers on offer come from the pricing model, so this screen cannot offer a plan that does not exist.`}
        />
        <AdminPanel
          href="/admin/requests"
          title="Upgrade requests"
          body="Everything a customer has asked to move to, with approve and reject side by side. Approving moves the plan and closes the request in one transaction; rejecting never touches the account."
        />
        <AdminPanel
          href="/admin/sites"
          title="Sites"
          body={
            unowned > 0
              ? `${sites} sites, ${unowned} of them with no owner. The owner column is the tenancy boundary everywhere else in the product.`
              : `${sites} sites, all with an owner.`
          }
        />
        <AdminPanel
          href="/admin/email"
          title="Email"
          body={
            email.sending
              ? `Sending from ${email.from}. ${email.last24h} message${email.last24h === 1 ? "" : "s"} in the last day, ${email.failed} failed in all.`
              : `${email.failed} message${email.failed === 1 ? "" : "s"} could not be sent. Password reset, scan reports and upgrade notices all depend on this — the panel says exactly what is missing.`
          }
        />
        {superadmin ? (
          <AdminPanel
            href="/admin/admins"
            title="Admins"
            body={`${admins} accounts hold the admin role. You are the superadmin named by ${SUPERADMIN_ENV}, and you are the only account that can grant or revoke it.`}
          />
        ) : null}
      </div>

      <p className="muted small" style={{ marginTop: 14 }}>
        Recovery path, if the last admin is removed or the superadmin address is
        unreachable: <code>npm run admin:set -- &lt;email&gt; on</code>. It is the
        only way to grant the role without signing in as somebody who already has
        it.
      </p>

      <p className="muted small" style={{ marginTop: 8 }}>
        <strong>Admin is not operator.</strong> This console moves plans and
        reads every site; it never deletes one. Cross-tenant deletion and
        competitor lookups stay behind the separate <code>isOperator</code>
        flag, which is the broadest privilege in the product and is deliberately
        not bundled into the admin role — an admin who fat-fingers a site id
        cannot remove a customer's data, and one who does hold the operator flag
        can still do it honestly, as themselves.
      </p>
    </div>
  );
}

function Stat({
  label,
  value,
  note,
  href,
  tone,
}: {
  label: string;
  value: number;
  note: string;
  href: string;
  tone?: string;
}) {
  return (
    <Link href={href} className={`card stat-card${tone ? ` ${tone}` : ""}`}>
      <p className="stat-label">{label}</p>
      <p className="stat-value">{value}</p>
      <p className="muted small">{note}</p>
    </Link>
  );
}

function AdminPanel({
  href,
  title,
  body,
}: {
  href: string;
  title: string;
  body: string;
}) {
  return (
    <Link href={href} className="card admin-panel">
      <p className="section-title">{title}</p>
      <p className="muted small">{body}</p>
      <span className="admin-panel-go" aria-hidden="true">
        Open →
      </span>
    </Link>
  );
}
