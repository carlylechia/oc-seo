import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { getSession } from "@/lib/auth/session";
import { sendEmail } from "@/lib/email/provider";
import { buildUpgradeRequest } from "@/lib/email/upgrade-request";
import { CONTACT_EMAIL } from "@/lib/brand";
import { PLANS, type PlanId } from "@/lib/pricing";
import { securityEvent } from "@/lib/security/events";
import { checkRateLimit, rateLimited } from "@/lib/security/rate-limit";
import { toSafeErrorMessage } from "@/lib/security/errors";

/**
 * Ask the operator to move our plan.
 *
 * Checkout does not exist yet, so this is the honest "upgrade": a row in the
 * admin queue plus an email to the operator. The row is written *first*, so
 * the request exists even if the mail provider is down, misconfigured or
 * rate-limited — the queue is the mechanism, the email is the notification
 * that someone should look at it. Nothing on the account changes: the plan
 * moves only when an admin approves in `/admin/requests` or an operator runs
 * `npm run plans:set` after verifying payment.
 *
 * Constraints deliberately tight: this route can send mail to a fixed
 * operator address, so it is limited per account and never a free
 * mail-cannon. The plan is enum-checked, so a typo cannot create a request
 * for a tier that does not exist. The email on the row is copied from the
 * authenticated session, never from the body.
 */
const PLAN_IDS = PLANS.map((p) => p.id) as [PlanId, ...PlanId[]];

const BodySchema = z.object({
  plan: z.enum(PLAN_IDS),
  note: z.string().max(2000).optional(),
});

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  }

  const limit = await checkRateLimit({
    name: "upgrade:user",
    scope: session.user.id,
    max: 5,
    windowMs: 3_600_000,
  });
  if (!limit.allowed) {
    securityEvent("rate_limited", { route: "upgrade", bucket: "upgrade:user" }, "warn");
    return rateLimited(limit.resetMs);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON" }, { status: 400 });
  }
  const parsed = BodySchema.safeParse(body ?? {});
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Pick a plan to ask about. Those are the plans we offer." },
      { status: 400 },
    );
  }

  const planId = parsed.data.plan;
  // Asking for the tier you are already on is not a request, it is a mistake.
  // Saying so is better than creating a row an admin has to dismiss.
  if (planId === "trial") {
    return NextResponse.json(
      { error: "The trial is free — there is nothing to upgrade from it. Ask about Personal or Agency." },
      { status: 400 },
    );
  }

  const plan = PLANS.find((p) => p.id === planId);
  if (!plan) {
    // Unreachable via zod, but the price is read from `plan` below, so the
    // impossible branch is handled rather than assumed.
    return NextResponse.json({ error: "Unknown plan." }, { status: 400 });
  }

  const note = parsed.data.note?.trim() || undefined;

  try {
    const row = await prisma.upgradeRequest.create({
      data: {
        userId: session.user.id,
        email: session.user.email,
        plan: planId,
        note,
      },
      select: { id: true, plan: true },
    });

    const result = await sendEmail(
      buildUpgradeRequest({
        to: CONTACT_EMAIL,
        fromEmail: session.user.email,
        fromName: session.user.name ?? "",
        requestedPlan: `${plan.name} (${plan.price} ${plan.pricePer})`,
        planId,
        note,
      }),
      "upgrade_request",
      {
        userId: session.user.id,
        upgradeRequestId: row.id,
      },
    );

    securityEvent("upgrade_requested", { plan: row.plan, requestId: row.id });
    if (!result.ok) {
      // The row exists, so the request is genuinely queued. Only the
      // notification failed, and we say exactly that: the user's experience is
      // unchanged, the operator will still see it in the admin queue. We never
      // leak the mail provider's failure string, and we never delete a request
      // that was accepted.
      console.warn("Upgrade request email not delivered:", result.reason);
      return NextResponse.json(
        {
          ok: true,
          note: "Request queued. The email to the operator was unavailable, so it may take slightly longer to reply.",
        },
        { status: 201 },
      );
    }

    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (error) {
    console.error("Upgrade request failed:", error instanceof Error ? error.message : error);
    return NextResponse.json(
      { error: toSafeErrorMessage(error, "Could not send the request") },
      { status: 500 },
    );
  }
}
