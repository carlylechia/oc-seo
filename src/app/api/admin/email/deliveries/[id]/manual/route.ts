import { NextResponse } from "next/server";
import { adminApiUser } from "@/lib/auth/admin-guard";
import { markSentManually } from "@/lib/email/provider";
import { prisma } from "@/lib/db";

/**
 * Close a delivery by hand.
 *
 * ## The scenario
 *
 * Resend is unconfigured, or the domain is not verified yet, or Resend is down.
 * A customer is waiting for a password reset that will not arrive on its own. An
 * operator opens the delivery, copies the body, pastes it into their own mail
 * client and sends it. The row is now `manual` and stops being a permanently
 * failing entry in the queue.
 *
 * This endpoint does not send anything. It records that a human did. That split
 * is deliberate: a "send manually" button that secretly used the same broken
 * provider would report success while nothing left, which is precisely the bug
 * the whole `EmailDelivery` table exists to make visible.
 *
 * ## Why admin, not superadmin
 *
 * It sends no message and touches no privilege — it changes one status on one
 * row to `manual`, which is `SetNull`-safe, audited and reversible by the
 * superadmin. The sensitive act (mail leaving the building) already happened, in
 * the operator's own mail client, where this application cannot see it.
 */
export const dynamic = "force-dynamic";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await adminApiUser("admin/email/deliveries/manual");
  if (!auth.ok) return auth.response;

  const { id } = await context.params;

  const existing = await prisma.emailDelivery.findUnique({
    where: { id },
    select: { id: true, status: true, to: true, kind: true },
  });
  if (!existing) {
    return NextResponse.json({ error: "No such delivery." }, { status: 404 });
  }

  // Idempotent and honest: a row already closed as `sent` or `manual` is not
  // re-marked, and the operator is told that rather than being shown a success
  // that changed nothing.
  if (existing.status === "manual") {
    return NextResponse.json({ ok: true, alreadyMarked: true, delivery: existing });
  }

  const updated = await markSentManually(id);
  if (!updated) {
    return NextResponse.json(
      { error: "That delivery was already accepted by a provider, so it cannot be closed by hand." },
      { status: 409 },
    );
  }

  return NextResponse.json({
    ok: true,
    alreadyMarked: false,
    delivery: { ...existing, status: "manual" },
  });
}
