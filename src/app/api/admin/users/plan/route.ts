import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { adminApiUser } from "@/lib/auth/admin-guard";
import { TRIAL_DAYS, PLANS, type PlanId } from "@/lib/pricing";
import { toSafeErrorMessage } from "@/lib/security/errors";
import { securityEvent } from "@/lib/security/events";

const PLAN_IDS = ["trial", "personal", "agency"] as const;

/**
 * Move an account's plan.
 *
 * Admin-scoped in the route, same rules as `npm run plans:set`: trial moves
 * (re)stamp `trialEndsAt`, paid moves clear it. The superadmin's own account
 * can be moved by the env anchor alone.
 */
const BodySchema = z.object({
  userId: z.string().min(1),
  plan: z.enum(PLAN_IDS),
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

  try {
    const update =
      parsed.data.plan === "trial"
        ? {
            plan: "trial" as PlanId,
            trialEndsAt: new Date(Date.now() + TRIAL_DAYS * 24 * 3_600_000),
          }
        : { plan: parsed.data.plan as PlanId, trialEndsAt: null };

    const user = await prisma.user.update({
      where: { id: parsed.data.userId },
      data: update,
      select: { email: true, plan: true, trialEndsAt: true },
    });

    securityEvent("admin_user_plan_changed" as never, { email: user.email, plan: user.plan }, "warn");
    return NextResponse.json({ ok: true, user });
  } catch (error) {
    console.error("Admin plan update failed:", error instanceof Error ? error.message : error);
    return NextResponse.json(
      { error: toSafeErrorMessage(error, "Could not move that plan") },
      { status: 500 },
    );
  }
}
