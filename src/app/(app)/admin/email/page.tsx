import type { Metadata } from "next";
import { requireAdminUser } from "@/lib/auth/admin-guard";
import { isSuperadminEmail } from "@/lib/auth/admin";
import { emailReadiness } from "@/lib/email/readiness";
import { prisma } from "@/lib/db";
import { EmailConsole } from "./email-console";

/**
 * The email console: what is broken, how to fix it, and every message this
 * deployment has tried to send.
 *
 * ## Why this screen had to exist
 *
 * Three features were blocked on one missing environment variable, and all three
 * failed *silently* in ways that were indistinguishable from each other:
 *
 * - **Password reset.** A customer asks to reset, the flow reports success, and
 *   nothing is sent. The failure is deliberately hidden from the customer —
 *   telling them their reset email failed is an account-existence oracle — which
 *   left stdout logs as the only place the truth existed. This is the worst of
 *   the three: an account that cannot be recovered into, with nobody alerted.
 * - **Scan reports.** The scan runs and the report is on screen, so this one
 *   degraded visibly.
 * - **Upgrade notifications.** Degraded to a queue nobody is told about.
 *
 * So the honest state of "is email working" was a log line. This page is that
 * question, answered.
 *
 * ## What it deliberately does not do
 *
 * It does not check DNS. Whether SPF and DKIM are published correctly is not
 * knowable from this application, and a check that said "looks fine" while the
 * domain was unverified would be worse than no check. The readiness panel states
 * what to configure, and the test send is the only proof that counts.
 */

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Email",
  robots: { index: false, follow: false },
};

const MAX_ROWS = 200;

export default async function AdminEmailPage() {
  const me = await requireAdminUser();
  const superadmin = isSuperadminEmail(me.email);
  const readiness = emailReadiness();

  const [deliveries, failed, queued, sent, manual, last24h] = await Promise.all([
    prisma.emailDelivery.findMany({
      orderBy: { createdAt: "desc" },
      take: MAX_ROWS,
      select: {
        id: true,
        to: true,
        subject: true,
        kind: true,
        status: true,
        error: true,
        text: true,
        createdAt: true,
        sentAt: true,
        manualAt: true,
        providerId: true,
        user: { select: { email: true } },
        lead: { select: { siteUrl: true } },
      },
    }),
    prisma.emailDelivery.count({ where: { status: "failed" } }),
    prisma.emailDelivery.count({ where: { status: "queued" } }),
    prisma.emailDelivery.count({ where: { status: "sent" } }),
    prisma.emailDelivery.count({ where: { status: "manual" } }),
    prisma.emailDelivery.count({
      where: { createdAt: { gte: new Date(Date.now() - 86_400_000) } },
    }),
  ]);

  return (
    <EmailConsole
      readiness={readiness}
      canSend={superadmin}
      counts={{ failed, queued, sent, manual, last24h }}
      deliveries={deliveries.map((d) => ({
        id: d.id,
        to: d.to,
        subject: d.subject,
        kind: d.kind,
        status: d.status,
        error: d.error,
        text: d.text,
        createdAt: d.createdAt.toISOString(),
        sentAt: d.sentAt?.toISOString() ?? null,
        manualAt: d.manualAt?.toISOString() ?? null,
        providerId: d.providerId,
        userEmail: d.user?.email ?? null,
        leadSite: d.lead?.siteUrl ?? null,
      }))}
      totalDeliveries={deliveries.length}
    />
  );
}