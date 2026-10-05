import { NextResponse } from "next/server";
import { z } from "zod";
import { superadminApiUser } from "@/lib/auth/admin-guard";
import { sendEmail } from "@/lib/email/provider";
import { buildPasswordReset } from "@/lib/email/password-reset";
import { emailReadiness } from "@/lib/email/readiness";
import { SITE_URL } from "@/lib/brand";
import { checkRateLimit, rateLimited } from "@/lib/security/rate-limit";
import { toSafeErrorMessage } from "@/lib/security/errors";

/**
 * Send a real message from the console. Superadmin only.
 *
 * ## Why this exists
 *
 * Buying a domain and setting `EMAIL_FROM` to it is **not** enough — the domain
 * also has to be verified in Resend, and SPF/DKIM/DMARC are DNS records this
 * application cannot read. There is no substitute for a message that actually
 * arrives. So when the operator adds a domain, the only honest confirmation is
 * a real send, and this is it.
 *
 * ## Why it sends a reset email specifically
 *
 * Because it is the template with the most going wrong: an absolute link, a
 * branded sender, a one-hour expiry claim and a preheader. If a domain delivers
 * that, it will deliver the other two. A "test" template would prove less.
 *
 * ## Two things it will not do
 *
 * 1. **Default the recipient to the operator's own address.** That is exactly
 *    the case Resend's shared onboarding domain permits, so a self-send passes
 *    while every customer-facing send fails. The bug this guards against is the
 *    one you would ship with.
 * 2. **Send a live reset token.** The URL is inert. A console that generated real
 *    tokens for an arbitrary address would be a working account-takeover tool
 *    behind a login.
 */
const BodySchema = z.object({
  to: z.string().email().max(320),
});

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const auth = await superadminApiUser("admin/email/send");
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON" }, { status: 400 });
  }
  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "A recipient address is required." }, { status: 400 });
  }

  const to = parsed.data.to.toLowerCase();

  // Checked here too, so the console gets a specific answer about *why* rather
  // than a generic provider refusal. `sendEmail` enforces it regardless — this
  // is for the message, not for the safety.
  const readiness = emailReadiness();
  if (!readiness.canSelfTest) {
    return NextResponse.json(
      {
        ok: false,
        reason:
          readiness.problems[0] ??
          "Email is not configured. Set RESEND_API_KEY and EMAIL_FROM.",
      },
      { status: 400 },
    );
  }
  if (!readiness.sending && readiness.selfTestTo && to !== readiness.selfTestTo) {
    return NextResponse.json(
      {
        ok: false,
        reason: `While EMAIL_FROM is on Resend's onboarding domain, a test can only go to ${readiness.selfTestTo}. Verify a real domain to test any other address.`,
      },
      { status: 400 },
    );
  }

  // This sends real mail to real people. Unthrottled it is a mail cannon with a
  // login in front of it, so it carries the same fixed-window discipline as the
  // public lead path.
  const limit = await checkRateLimit({
    name: "admin-email",
    scope: auth.user.email,
    max: 20,
    windowMs: 3_600_000,
  });
  if (!limit.allowed) return rateLimited(limit.resetMs);

  try {
    const result = await sendEmail(
      buildPasswordReset({
        to,
        name: auth.user.name,
        url: `${SITE_URL}/reset-password/example-token-not-a-real-reset`,
        requestIp: "the admin console",
      }),
      "test",
    );

    // 502 on a provider rejection rather than 500: the request was well-formed
    // and this application did its job — upstream refused. The console shows
    // the reason either way.
    return NextResponse.json(
      { ok: result.ok, id: result.id, reason: result.reason, deliveryId: result.deliveryId },
      { status: result.ok ? 201 : 502 },
    );
  } catch (error) {
    console.error("Admin email test failed:", error instanceof Error ? error.message : error);
    return NextResponse.json(
      { error: toSafeErrorMessage(error, "Could not send that message") },
      { status: 500 },
    );
  }
}
