import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { adminApiUser } from "@/lib/auth/admin-guard";
import { TRIAL_DAYS, type PlanId } from "@/lib/pricing";
import { toSafeErrorMessage } from "@/lib/security/errors";
import { securityEvent } from "@/lib/security/events";

const BodySchema = z.object({
  id: z.string().min(1),
  action: z.enum(["approve", "reject"]),
});

export const dynamic = "force-dynamic";

/**
 * Close an upgrade request. Approve also moves the account's plan in the same
 * transaction; reject only closes the request, never touches the plan.
 */
export async function POST(request: Request) {
  const auth = await adminApiUser("admin/requests");
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON" }, { status: 400 });
  }
  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "id and action are required" }, { status: 400 });
  }

  try {
    const result = await prisma.$transaction(async (tx) => {
      const requestRow = await tx.upgradeRequest.findUnique({
        where: { id: parsed.data.id },
        select: { id: true, userId: true, email: true, plan: true, status: true },
      });
      if (!requestRow) throw new Error("NOT_FOUND");
      if (requestRow.status !== "pending") throw new Error("NOT_PENDING");

      if (parsed.data.action === "approve") {
        const update =
          requestRow.plan === "trial"
            ? { plan: "trial" as PlanId, trialEndsAt: new Date(Date.now() + TRIAL_DAYS * 24 * 3_600_000) }
            : { plan: requestRow.plan as PlanId, trialEndsAt: null };
        const user = await tx.user.update({
          where: { id: requestRow.userId },
          data: update,
          select: { email: true, plan: true, trialEndsAt: true },
        });
        await tx.upgradeRequest.update({
          where: { id: requestRow.id },
          data: { status: "approved", processedAt: new Date() },
        });
        return { ended: "approved", user };
      }

      await tx.upgradeRequest.update({
        where: { id: requestRow.id },
        data: { status: "rejected", processedAt: new Date() },
      });
      return { ended: "rejected" as const };
    });

    if (result.ended === "approved") {
      securityEvent("admin_request_approved", { email: result.user.email, plan: result.user.plan }, "warn");
    } else {
      securityEvent("admin_request_rejected", { requestId: parsed.data.id }, "warn");
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof Error && error.message === "NOT_FOUND") {
      return NextResponse.json({ error: "Unknown request" }, { status: 404 });
    }
    if (error instanceof Error && error.message === "NOT_PENDING") {
      return NextResponse.json({ error: "Request is no longer open" }, { status: 409 });
    }
    console.error("Admin request close failed:", error instanceof Error ? error.message : error);
    return NextResponse.json(
      { error: toSafeErrorMessage(error, "Could not update that request") },
      { status: 500 },
    );
  }
}
