import { z } from "zod";
import { prisma } from "@/lib/db";
import { runAndSaveAudit } from "@/lib/audit/service";
import { sendEmail } from "@/lib/email/provider";
import { buildScanReport } from "@/lib/email/scan-report";
import { SITE_URL } from "@/lib/brand";
import { getSession } from "@/lib/auth/session";

/**
 * The free scan: an email address and a URL, in exchange for a real audit.
 *
 * This is the highest-leverage thing in the product. The competitor gates an
 * email behind a Stripe checkout, which means nobody sees anything first. Giving
 * a genuine audit away before asking for anything is both better conversion and
 * the honest version of the same funnel.
 */

export const LeadRequestSchema = z.object({
  email: z.string().email("That does not look like an email address").max(254),
  url: z.string().min(1).max(2048),
  /**
   * Explicit and separate from the transactional permission to send the report.
   *
   * A single pre-ticked box asking for both is the pattern that ends up in a
   * GDPR complaint: consent to receive the thing you asked for is not consent to
   * a marketing list, and conflating them is exactly what regulators have been
   * fining for.
   */
  marketingOptIn: z.boolean().default(false),
});

export interface ScanOutcome {
  ok: boolean;
  crawlRunId?: string;
  siteId?: string;
  reportUrl?: string;
  score?: number;
  /** Why the email did not go out. Shown to the user; never hidden. */
  emailReason?: string;
  error?: string;
}

/** Pages crawled for an anonymous scan. */
export const FREE_SCAN_PAGES = 10;

export async function runFreeScan(
  raw: unknown,
): Promise<ScanOutcome> {
  const parsed = LeadRequestSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "That request was not valid.",
    };
  }

  const { email, url, marketingOptIn } = parsed.data;
  const emailLower = email.trim().toLowerCase();

  // Validate the target through the same path the crawler uses, so the SSRF
  // guards apply here too. A public lead form is the most exposed entry point in
  // the app and must not become a way to scan the private network.
  const { AuditRequestSchema } = await import("@/lib/audit/input");
  const validated = AuditRequestSchema.safeParse({
    url,
    maxPages: FREE_SCAN_PAGES,
  });
  if (!validated.success) {
    return {
      ok: false,
      error: validated.error.issues[0]?.message ?? "That URL cannot be audited.",
    };
  }

  const session = await getSession();

  const { crawlRunId, siteId, origin } = await runAndSaveAudit(validated.data);

  // Attach to the account if there is one, so a signed-in user's scan is theirs.
  if (session) {
    await prisma.site.updateMany({
      where: { id: siteId, OR: [{ ownerId: null }, { ownerId: session.user.id }] },
      data: { ownerId: session.user.id },
    });
  }

  // Persist the lead before sending, so a provider failure still leaves a record
  // and the address is never collected for nothing.
  await prisma.lead.create({
    data: {
      email: emailLower,
      siteUrl: origin,
      crawlRunId,
      marketingOptIn,
      ownerId: session?.user.id ?? null,
    },
  });

  // Report URL. A signed-in user gets the workspace; an anonymous one gets a
  // tokenised public page, because the workspace is behind auth and would 404.
  const reportUrl = session
    ? `${SITE_URL}/sites/${siteId}`
    : `${SITE_URL}/scan/${crawlRunId}`;

  const run = await prisma.crawlRun.findUnique({
    where: { id: crawlRunId },
    select: {
      score: true,
      pagesCrawled: true,
      issues: { take: 5, orderBy: [{ severity: "asc" }], select: { message: true, severity: true } },
    },
  });

  const emailResult = await sendEmail(
    buildScanReport({
      to: emailLower,
      origin,
      hostname: new URL(origin).hostname,
      score: run?.score ?? 0,
      pagesCrawled: run?.pagesCrawled ?? 0,
      pagesFailed: 0,
      reportUrl,
      topFindings: (run?.issues ?? []).map((i) => ({
        message: i.message,
        severity: i.severity,
      })),
      marketingOptIn,
    }),
  );

  return {
    ok: true,
    crawlRunId,
    siteId,
    reportUrl,
    score: run?.score ?? undefined,
    emailReason: emailResult.ok ? undefined : emailResult.reason,
  };
}
