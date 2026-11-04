import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession, loadOwnedSite } from "@/lib/auth/session";
import { loadSiteReport, reportFilename } from "@/lib/report/model";
import { renderReportPdf } from "@/lib/report/pdf";
import { buildSiteReportEmail } from "@/lib/email/site-report";
import { sendEmail } from "@/lib/email/provider";
import { emailReadiness } from "@/lib/email/readiness";
import { checkRateLimit, rateLimited } from "@/lib/security/rate-limit";
import { securityEvent } from "@/lib/security/events";
import { toSafeErrorMessage } from "@/lib/security/errors";

/**
 * Email a site's complete SEO report to a client, with the PDF attached.
 *
 * ## Why the recipient is typed every time
 *
 * A client's address is personal data we do not need to keep in order to send
 * them a report. It is supplied for this send, used, and recorded only in the
 * delivery log (which exists so "did they get it?" has an answer). Storing it on
 * the site would make every future send a guess about whether the address is
 * still current.
 *
 * ## Why this is throttled
 *
 * An authenticated endpoint that sends real mail with a real document attached
 * is a mail cannon if left uncapped. The limit is per account, not per site, so
 * creating more sites does not buy more sends.
 */
export const dynamic = "force-dynamic";

const BodySchema = z.object({
  to: z.string().trim().email().max(320),
  note: z.string().max(2000).optional(),
  crawlRunId: z.string().max(64).optional(),
});

export async function POST(
  request: Request,
  { params }: { params: Promise<{ siteId: string }> },
) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Sign in to send a report." }, { status: 401 });
  }

  const { siteId } = await params;
  const site = await loadOwnedSite<{ id: string; origin: string }>(siteId, {
    id: true,
    origin: true,
  });
  if (!site) {
    return NextResponse.json({ error: "No such site." }, { status: 404 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON" }, { status: 400 });
  }

  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "A valid client email address is required.",
        details: parsed.error.flatten().fieldErrors,
      },
      { status: 400 },
    );
  }

  // Say exactly what is missing before rendering anything. The provider layer
  // enforces the same rule, but an operator needs the reason, not a generic
  // "could not send".
  const readiness = emailReadiness();
  if (!readiness.sending) {
    return NextResponse.json(
      {
        ok: false,
        reason:
          readiness.problems[0] ??
          "Email is not configured. Set RESEND_API_KEY and a verified EMAIL_FROM.",
      },
      { status: 400 },
    );
  }

  const limit = await checkRateLimit({
    name: "report-email",
    scope: session.user.id,
    max: 20,
    windowMs: 3_600_000,
  });
  if (!limit.allowed) {
    securityEvent("rate_limited", { route: "report-email", bucket: "report-email" }, "warn");
    return rateLimited(limit.resetMs);
  }

  try {
    const model = await loadSiteReport({
      siteId,
      crawlRunId: parsed.data.crawlRunId ?? null,
    });
    if (!model) {
      return NextResponse.json({ error: "No such site." }, { status: 404 });
    }

    const pdf = await renderReportPdf(model);
    const attachmentName = reportFilename(model.site.hostname, model.generatedAt);

    const email = buildSiteReportEmail({
      to: parsed.data.to,
      model,
      senderName: session.user.name?.trim() || session.user.email,
      attachmentName,
      noteText: parsed.data.note ?? null,
    });

    const result = await sendEmail(
      {
        ...email,
        attachments: [
          {
            filename: attachmentName,
            content: Buffer.from(pdf).toString("base64"),
          },
        ],
      },
      "site_report",
      { userId: session.user.id },
    );

    return NextResponse.json(
      {
        ok: result.ok,
        reason: result.reason,
        deliveryId: result.deliveryId,
        attachment: attachmentName,
      },
      { status: result.ok ? 201 : 502 },
    );
  } catch (error) {
    console.error(
      "Report email failed:",
      error instanceof Error ? error.message : error,
    );
    return NextResponse.json(
      { error: toSafeErrorMessage(error, "Could not send that report") },
      { status: 500 },
    );
  }
}
