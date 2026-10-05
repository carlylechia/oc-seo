import { NextResponse } from "next/server";
import { z } from "zod";
import { runFreeScan } from "@/lib/leads/free-scan";
import {
  checkRateLimit,
  clientIp,
  emailScope,
  rateLimited,
} from "@/lib/security/rate-limit";
import { securityEvent } from "@/lib/security/events";
import { toSafeErrorMessage } from "@/lib/security/errors";
import { publicEmailMessage } from "@/lib/email/readiness";

/**
 * Free scan submission.
 *
 * Deliberately unauthenticated. The point of the funnel is that a stranger gets
 * a real audit before being asked to create an account; gating it would make it
 * the same signup wall the competitor already has.
 *
 * That is also why it is the most exposed route in the app, and it is hardened
 * accordingly:
 *
 * - the target goes through the crawler's SSRF guards, so the form cannot be
 *   pointed at a private network
 * - the page count is capped low and fixed server-side, ignoring any client value
 * - the address is stored even when sending fails, so an email is never collected
 *   for nothing
 * - both the caller and the address are rate-limited, so one actor cannot turn
 *   the funnel into a crawl service or an email cannon
 */

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON" }, { status: 400 });
  }

  // Cheap abuse gates before the expensive crawl. The email shape is checked
  // first so the per-address bucket keys on something real; a malformed body
  // never reaches either bucket.
  const email =
    typeof body === "object" && body !== null && "email" in body
      ? String((body as { email: unknown }).email ?? "")
      : "";
  const ip = clientIp(request);

  const [byIp, byEmail] = await Promise.all([
    checkRateLimit({ name: "leads:ip", scope: ip, max: 10, windowMs: 3_600_000 }),
    ...(email
      ? [
          checkRateLimit({
            name: "leads:email",
            scope: emailScope(email),
            max: 5,
            windowMs: 86_400_000,
          }),
        ]
      : []),
  ]);
  const buckets = [
    { name: "leads:ip" as const, check: byIp },
    ...(byEmail ? [{ name: "leads:email" as const, check: byEmail }] : []),
  ];
  const denial = buckets.find((bucket) => !bucket.check.allowed);
  if (denial) {
    securityEvent("rate_limited", { route: "leads", bucket: denial.name }, "warn");
    return rateLimited(denial.check.resetMs);
  }

  try {
    const result = await runFreeScan(body);

    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 400 });
    }

    return NextResponse.json(
      {
        crawlRunId: result.crawlRunId,
        reportUrl: result.reportUrl,
        score: result.score,
        // A boolean, and deliberately not the provider's reason string. The
        // reason names missing environment variables and unverified domains —
        // handing that to a stranger on a public form is a free map of how this
        // deployment is misconfigured. The page says email could not be sent;
        // the operator finds out why in /admin/email, which is where the
        // `EmailDelivery` row already is.
        emailSent: !result.emailReason,
        emailMessage: result.emailReason ? publicEmailMessage() : undefined,
      },
      { status: 201 },
    );
  } catch (error) {
    console.error("Scan failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: toSafeErrorMessage(error, "Scan failed") }, { status: 500 });
  }
}
