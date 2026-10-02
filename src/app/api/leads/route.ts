import { NextResponse } from "next/server";
import { runFreeScan } from "@/lib/leads/free-scan";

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
 *
 * Rate limiting is not implemented here. It needs a shared store, and this is the
 * one route where an in-memory limit would be useless — see the README.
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
        // Present only when the provider rejected it. Returned so the page can
        // say so plainly instead of implying an email is on its way.
        emailSent: !result.emailReason,
        emailReason: result.emailReason,
      },
      { status: 201 },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Scan failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
