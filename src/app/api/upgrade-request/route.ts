import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { sendEmail } from "@/lib/email/provider";
import { buildUpgradeRequest } from "@/lib/email/upgrade-request";
import { CONTACT_EMAIL } from "@/lib/brand";
import { securityEvent } from "@/lib/security/events";
import { checkRateLimit, rateLimited } from "@/lib/security/rate-limit";
import { toSafeErrorMessage } from "@/lib/security/errors";

/**
 * Ask the operator to move our plan.
 *
 * Checkout does not exist yet, so this is the honest "upgrade": the account
 * gets an email that the human who controls the plus tier received, and the
 * requester is told to expect a reply with an invoice/checkout link. Nothing
 * changes on the row — the plan only moves when the operator runs
 * `npm run plans:set` after verifying payment.
 *
 * Constraints deliberately tight: this route sends email to a fixed
 * operator address, so it is limited per account and never a free
 * mail-cannon. Whether the request matches an account's real email is
 * authenticated truth, not user input.
 */
const BodySchema = z.object({
  plan: z.string().min(1).max(32).optional(),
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
    return NextResponse.json({ error: "That request was not valid." }, { status: 400 });
  }

  const requestedPlan = (parsed.data.plan ?? "Personal").slice(0, 32);
  const note = parsed.data.note?.trim() || undefined;

  try {
    const result = await sendEmail(
      buildUpgradeRequest({
        to: CONTACT_EMAIL,
        fromEmail: session.user.email,
        fromName: session.user.name ?? "",
        requestedPlan,
        note,
      }),
    );

    securityEvent("upgrade_requested", { plan: requestedPlan });
    if (!result.ok) {
      console.warn("Upgrade request email not delivered:", result.reason);
      // The user experience is the same either way: the request is recorded
      // in the server log and the operator can be asked directly. We never
      // leak the mail provider's failure string into a user response, and we
      // never invent a success confirmation when the email did not leave.
      return NextResponse.json(
        {
          ok: true,
          note: "Request logged; email to the operator was unavailable. We have your request and will still reply.",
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
