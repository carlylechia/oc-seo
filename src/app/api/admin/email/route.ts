import { NextResponse } from "next/server";
import { adminApiUser } from "@/lib/auth/admin-guard";
import { emailReadiness } from "@/lib/email/readiness";
import { prisma } from "@/lib/db";

/**
 * Email readiness and delivery counts, for the console header.
 *
 * **Admin, not superadmin.** Seeing that email is broken is diagnosis, and
 * diagnosing a mail problem is the ordinary case — an operator looking at a
 * customer who says the reset never arrived needs this page. *Sending* is the
 * act that reaches a stranger, so that lives behind its own route with the
 * stricter guard. Reading a readiness object is not a capability worth splitting.
 *
 * Deliberately no API key in the payload. `emailReadiness()` reports whether one
 * is present; the key itself is read in exactly one place, the provider.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await adminApiUser("admin/email");
  if (!auth.ok) return auth.response;

  const [failed, queued, sent, manual, last24h] = await Promise.all([
    prisma.emailDelivery.count({ where: { status: "failed" } }),
    prisma.emailDelivery.count({ where: { status: "queued" } }),
    prisma.emailDelivery.count({ where: { status: "sent" } }),
    prisma.emailDelivery.count({ where: { status: "manual" } }),
    prisma.emailDelivery.count({
      where: { createdAt: { gte: new Date(Date.now() - 86_400_000) } },
    }),
  ]);

  return NextResponse.json({
    readiness: emailReadiness(),
    counts: { failed, queued, sent, manual, last24h },
  });
}
