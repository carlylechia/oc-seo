import { SITE_URL } from "@/lib/brand";
import type { EmailMessage } from "./provider";

/**
 * The scan report email.
 *
 * ## On the wording
 *
 * This email is the whole reason the feature exists, so the copy is doing real
 * work. It follows the same rule the rest of the product does: state what was
 * found, show the evidence, and name the ceiling.
 *
 * Deliberately *not* doing:
 *
 * - **No fake urgency.** No "your site will lose traffic", no countdown. The
 *   scan found what it found and the reader can check it.
 * - **No scolding.** "Your site is broken" is both false — most sites have
 *   issues, that is why the tool exists — and the fastest way to get an email
 *   marked as spam.
 * - **No soft unsubscribe** dressed as one. It is transactional: they typed their
 *   address to get this. A "click here to stop receiving these" on a report
 *   someone requested trains people to distrust the sender, which costs us
 *   deliverability on the transactional mail that actually matters.
 *
 * What it does: leads with the single most valuable number, shows the top three
 * findings with their evidence, and ends on the one action that is cheapest to
 * take. A reader who does only one thing should do the thing we ranked first.
 */

export interface ScanReportInput {
  to: string;
  origin: string;
  hostname: string;
  score: number;
  pagesCrawled: number;
  pagesFailed: number;
  /** Report URL. The fallback when email fails, and the thing worth bookmarking. */
  reportUrl: string;
  topFindings: { message: string; severity: string }[];
  marketingOptIn: boolean;
}

function severityRank(s: string): number {
  return { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3, INFO: 4 }[s] ?? 5;
}

export function buildScanReport(input: ScanReportInput): EmailMessage {
  const { hostname, score, pagesCrawled, topFindings, reportUrl } = input;

  const MAX_SHOWN = 5;

  const ordered = [...topFindings].sort(
    (a, b) => severityRank(a.severity) - severityRank(b.severity),
  );

  const findings = ordered.slice(0, MAX_SHOWN);

  // Counted against everything the caller gave us, not against what we display.
  // An earlier version sliced to 5, rendered 3 and said "plus 2 more" — so a
  // nine-finding scan read as a five-finding one. A wrong count in a report
  // about honesty is the worst possible place to be wrong.
  const restCount = Math.max(0, ordered.length - findings.length);

  const subject = `${hostname}: ${score}/100 — ${findings.length} issue${findings.length === 1 ? "" : "s"} worth fixing`;

  const findingsHtml = findings
    .map(
      (f) => `
      <tr>
        <td style="padding:14px 0;border-bottom:1px solid #262d3a;vertical-align:top;">
          <div style="font-size:11px;letter-spacing:0.06em;text-transform:uppercase;color:#8b95a8;margin-bottom:4px;">${escapeHtml(f.severity)}</div>
          <div style="font-size:15px;line-height:1.5;color:#e7eaf0;">${escapeHtml(f.message)}</div>
        </td>
      </tr>`,
    )
    .join("");

  const html = `<!doctype html>
<html>
<body style="margin:0;padding:0;background:#0b0d12;font-family:ui-sans-serif,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0b0d12;padding:32px 16px;">
    <tr><td align="center">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;">

        <tr><td style="padding-bottom:28px;">
          <span style="display:inline-block;width:28px;height:28px;border-radius:7px;background:#5b8cff;vertical-align:middle;"></span>
          <span style="font-size:16px;font-weight:700;color:#e7eaf0;vertical-align:middle;margin-left:10px;">Techia SEO</span>
        </td></tr>

        <tr><td style="padding-bottom:8px;">
          <h1 style="font-size:26px;line-height:1.25;color:#ffffff;margin:0 0 12px;letter-spacing:-0.02em;">
            ${escapeHtml(hostname)} scored ${score}/100
          </h1>
          <p style="font-size:15px;line-height:1.6;color:#8b95a8;margin:0 0 28px;">
            We crawled ${pagesCrawled} page${pagesCrawled === 1 ? "" : "s"} and found
            ${findings.length} thing${findings.length === 1 ? "" : "s"} worth fixing.
            Here are the ones we would do first.
          </p>
        </td></tr>

        <tr><td style="background:#141821;border:1px solid #262d3a;border-radius:12px;padding:8px 22px;margin-bottom:24px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${findingsHtml}</table>
          ${restCount > 0 ? `<p style="font-size:13px;color:#8b95a8;margin:14px 0 8px;">Plus ${restCount} more, and the reasoning behind each one.</p>` : ""}
        </td></tr>

        <tr><td style="padding-bottom:28px;">
          <a href="${escapeHtml(reportUrl)}" style="display:inline-block;background:#5b8cff;color:#06101f;font-size:15px;font-weight:600;padding:13px 24px;border-radius:9px;text-decoration:none;">
            See the full report
          </a>
        </td></tr>

        <tr><td style="padding-top:24px;border-top:1px solid #262d3a;">
          <p style="font-size:13px;line-height:1.6;color:#8b95a8;margin:0 0 12px;">
            This report describes issues we can verify from your page source. It is not a
            promise of any ranking — those depend on content, competition and links, none of
            which we can measure from a crawl — and it says nothing about your backlinks.
          </p>
          <p style="font-size:12px;line-height:1.6;color:#8b95a8;margin:0;">
            Techia SEO · <a href="${escapeHtml(SITE_URL)}" style="color:#5b8cff;">techiaseo.com</a>
            You asked for this report, so we have sent it once. We do not sell addresses or
            pass them to anyone.
            ${input.marketingOptIn ? "" : "You were not signed up for product email."}
          </p>
        </td></tr>

      </table>
    </td></tr>
  </table>
</body>
</html>`;

  const textLines = findings.map((f) => `- [${f.severity}] ${f.message}`);
  const text = [
    `${hostname} scored ${score}/100`,
    "",
    `We crawled ${pagesCrawled} page${pagesCrawled === 1 ? "" : "s"} and found ${findings.length} thing${findings.length === 1 ? "" : "s"} worth fixing.`,
    "",
    ...textLines,
    ...(restCount > 0 ? ["", `Plus ${restCount} more in the full report.`] : []),
    "",
    `Full report: ${reportUrl}`,
    "",
    "This describes issues verifiable from your page source. It is not a promise of any ranking, and it says nothing about backlinks.",
    "",
    "Techia SEO",
    "You asked for this report, so we sent it once. We do not sell addresses or pass them to anyone.",
    input.marketingOptIn
      ? "You also asked for product email."
      : "You were not signed up for product email.",
  ].join("\n");

  return { to: input.to, subject, html, text };
}

/**
 * Escape interpolated values.
 *
 * Finding messages come from our own rules, but they contain page-derived text —
 * a page title, a filename — and a stray `<` in a title would otherwise break the
 * markup or inject into the email.
 */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
