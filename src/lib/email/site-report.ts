import { BRAND, COMPANY } from "@/lib/brand";
import type { ReportModel } from "@/lib/report/model";
import { shell, escapeHtml, note, EMAIL_COLOURS as C } from "./template";

/**
 * The email that carries a client's SEO report as a PDF attachment.
 *
 * ## Why the body still contains the summary
 *
 * Some clients read mail on a phone, some forward it, and some will never open
 * the attachment. The message has to stand on its own: the score, the number of
 * findings and the first few things to fix. The PDF is the complete document,
 * not the only copy of the argument.
 *
 * ## Why there is no link to the workspace
 *
 * The recipient is the client, not necessarily a user of this product. Sending
 * them an authenticated URL would either fail at the sign-in wall or, worse,
 * become a shareable link to another tenant's data. The attachment is the
 * deliverable.
 *
 * ## Transactional
 *
 * An operator chose this recipient and pressed send. That is the consent. The
 * message carries no marketing opt-in language and no unsubscribe link, because
 * claiming either would misdescribe it.
 */
export function buildSiteReportEmail({
  to,
  model,
  senderName,
  attachmentName,
  noteText,
}: {
  to: string;
  model: ReportModel;
  senderName: string;
  attachmentName: string;
  noteText?: string | null;
}) {
  const hostname = model.site.hostname;
  const measured = model.crawl !== null && model.crawl.score !== null;
  const scoreLine = measured ? `${model.crawl!.score}/100` : "not measured";

  const findings = model.technical.slice(0, 5);
  const subject = measured
    ? `${hostname} SEO report: ${scoreLine}, ${model.counts.issues} issue${model.counts.issues === 1 ? "" : "s"}`
    : `${hostname} SEO report`;

  const scoreSummary = measured
    ? `<strong>${escapeHtml(hostname)}</strong> scored <strong>${model.crawl!.score}</strong> out of 100 (${escapeHtml(model.crawl!.band.label.toLowerCase())}) across ${model.crawl!.pagesCrawled} page${model.crawl!.pagesCrawled === 1 ? "" : "s"}.`
    : `<strong>${escapeHtml(hostname)}</strong> could not be scored on this crawl. <strong>That is not a score of zero</strong> — it means the crawl did not collect enough readable evidence to judge the site.`;

  const findingsBlock =
    findings.length > 0
      ? `<h2 style="margin:28px 0 10px;font-size:15px;font-weight:700;color:${C.text};">What to fix first</h2>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px;">
    ${findings
      .map(
        (finding) => `<tr><td style="padding:9px 0;border-bottom:1px solid ${C.inset};font-size:14px;line-height:1.55;color:${C.text};">
      <span style="display:inline-block;min-width:78px;font-size:11px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:${C.muted};">${escapeHtml(finding.severity)}</span>${escapeHtml(finding.message)}
    </td></tr>`,
      )
      .join("")}
  </table>`
      : note(
          "No technical issues were flagged on this crawl. On a small crawl, read that as “not enough pages to be confident” rather than “nothing is wrong”.",
          "warn",
        );

  const personalNote = noteText?.trim()
    ? `<div style="margin:0 0 22px;padding:14px 16px;background:${C.inset};border-left:3px solid ${C.accent};border-radius:6px;font-size:14px;line-height:1.6;color:${C.text};white-space:pre-wrap;">${escapeHtml(noteText.trim())}</div>`
    : "";

  const body = `
  ${personalNote}
  ${note(scoreSummary)}
  <p style="margin:0 0 14px;font-size:14px;line-height:1.6;color:${C.text};">
    The complete report is attached as <strong>${escapeHtml(attachmentName)}</strong>. It includes the full technical audit, every prioritised opportunity, the keyword evidence and — where available — the competitor comparison and strategy plan.
  </p>
  ${findingsBlock}
  <p style="margin:0 0 14px;font-size:14px;line-height:1.6;color:${C.muted};">
    A score is not a promise. This report describes issues verifiable from your page source; it is not a prediction of rankings. Backlinks, domain authority and content quality are not things a crawler can read, so they are not scored.
  </p>
  <p style="margin:0;font-size:14px;line-height:1.6;color:${C.muted};">
    Every finding names the page and the check that produced it, so you can verify it rather than take our word for it.
  </p>`;

  const text = [
    personalNote ? `${noteText!.trim()}\n` : "",
    `Your ${BRAND} report for ${hostname} is attached.`,
    "",
    `Score: ${scoreLine}`,
    model.crawl
      ? `Pages crawled: ${model.crawl.pagesCrawled}${model.crawl.pagesFailed > 0 ? ` (${model.crawl.pagesFailed} failed)` : ""}`
      : "Pages crawled: none",
    `Findings: ${model.counts.issues} across ${model.counts.rules} distinct checks`,
    "",
    ...(findings.length > 0
      ? ["What to fix first:", ...findings.map((f) => `- [${f.severity}] ${f.message}`)]
      : ["No technical issues were flagged on this crawl."]),
    "",
    `The complete report is attached as ${attachmentName}.`,
    "",
    "A score is not a promise. We describe issues we can verify from a page,",
    "which is not a guarantee of how Google will rank you. Backlinks, content",
    "and domain authority are not things a crawler can read, so this report",
    "does not pretend to measure them.",
    "",
    `Sent by ${senderName} using ${BRAND}, made by ${COMPANY}.`,
  ]
    .filter((line, index, all) => !(line === "" && all[index - 1] === ""))
    .join("\n");

  return {
    to,
    subject,
    html: shell({
      preheader: `${hostname} scored ${scoreLine}. The full report is attached.`,
      brand: BRAND,
      heading: "Your SEO report",
      body,
      footnote: `${escapeHtml(senderName)} sent you this report about ${escapeHtml(hostname)}. It is not a mailing list. Sent by ${escapeHtml(COMPANY)}.`,
    }),
    text,
  };
}
