import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { adminApiUser } from "@/lib/auth/admin-guard";
import { PLANS, planEntitlement } from "@/lib/pricing";
import { toSafeErrorMessage } from "@/lib/security/errors";
import { securityEvent } from "@/lib/security/events";

/**
 * Move an account's plan.
 *
 * Admin-scoped in the route. The trial/paid date rules live in
 * `planEntitlement` so this route, the request-approval route, `plans:set` and
 * account provisioning cannot disagree about them — the clearing half is the
 * half that gets forgotten.
 */
const BodySchema = z.object({
  userId: z.string().min(1),
  plan: z.enum(PLANS.map((p) => p.id) as [string, ...string[]]),
});

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const auth = await adminApiUser("admin/users/plan");
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON" }, { status: 400 });
  }
  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "userId and plan are required" }, { status: 400 });
  }

  const entitlement = planEntitlement(parsed.data.plan as never);

  try {
    const user = await prisma.user.update({
      where: { id: parsed.data.userId },
      data: entitlement,
      select: { email: true, plan: true, trialEndsAt: true },
    });

    securityEvent("admin_user_plan_changed", {
      email: user.email,
      plan: user.plan,
      actor: auth.user.email,
    }, "warn");
    return NextResponse.json({ ok: true, user });
  } catch (error) {
    console.error("Admin plan update failed:", error instanceof Error ? error.message : error);
    return NextResponse.json(
      { error: toSafeErrorMessage(error, "Could not move that plan") },
      { status: 500 },
    );
  }
}
