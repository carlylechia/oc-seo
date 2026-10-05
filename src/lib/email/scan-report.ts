import { BRAND, COMPANY } from "@/lib/brand";
import { shell, button, escapeHtml, note, EMAIL_COLOURS as C } from "./template";

/** How many findings the email itself lists before deferring to the report. */
const FINDINGS_SHOWN = 5;

/**
 * Severity order, worst first.
 *
 * The crawler returns issues in its own order and the email must not inherit
 * it: this message is read on a phone in about ten seconds, so the one thing
 * that justifies its length is that the top of the list is the worst thing on
 * the list. `topFindings` is only truncated, never re-sorted, by the caller — so
 * the sort lives here where the contract is.
 */
const SEVERITY_ORDER = ["CRITICAL", "HIGH", "MEDIUM", "LOW", "INFO"] as const;

/**
 * The "your free scan is ready" email.
 *
 * Transactional: the person typed their address to get it. Sent regardless of
 * marketing consent, because consent to receive the report they asked for is the
 * request itself. It carries no opt-out link, and saying it did would be a lie
 * about what this message is — the tests hold that line.
 *
 * ## What this must not do
 *
 * It must not become a sales email. The recipient has a site they care about and
 * a report about it; the only job here is getting them to the report. Marketing
 * belongs in a separate, separately-consented channel that does not exist yet,
 * and when it does it will not be this template.
 *
 * ## The score, honestly
 *
 * `measured` is `typeof score === "number"` and nothing more: a real crawl of a
 * genuinely broken site can produce `0`, and that is a finding, not a failure to
 * measure. Collapsing the two would print "0/100" for a site we could not read
 * — a claim the customer would check, find false, and never trust again.
 */
export function buildScanReport({
  to,
  hostname,
  score,
  pagesCrawled,
  pagesFailed = 0,
  reportUrl,
  topFindings,
  marketingOptIn,
}: {
  to: string;
  origin: string;
  hostname: string;
  score: number | null | undefined;
  pagesCrawled: number;
  pagesFailed?: number;
  reportUrl: string;
  topFindings: { message: string; severity: string }[];
  marketingOptIn: boolean;
}) {
  const measured = typeof score === "number";
  const scoreLine = measured
    ? `${score}/100`
    : pagesCrawled === 0
      ? "not measured"
      : "partial";

  // Worst first, then truncated. Stable within a severity so two HIGH findings
  // keep the crawler's order rather than shuffling between runs.
  const ranked = [...topFindings].sort((a, b) => {
    const ai = SEVERITY_ORDER.indexOf(a.severity.toUpperCase() as (typeof SEVERITY_ORDER)[number]);
    const bi = SEVERITY_ORDER.indexOf(b.severity.toUpperCase() as (typeof SEVERITY_ORDER)[number]);
    // An unrecognised severity sorts last rather than first: better to bury an
    // unknown label than to let it displace a known CRITICAL.
    return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
  });

  const shown = ranked.slice(0, FINDINGS_SHOWN);
  const held = ranked.length - shown.length;

  const summary = measured
    ? `<strong>${escapeHtml(hostname)}</strong> scored <strong>${score}</strong> out of 100, crawling ${pagesCrawled} page${pagesCrawled === 1 ? "" : "s"}${pagesFailed > 0 ? ` (${pagesFailed} could not be fetched)` : ""}.`
    : `<strong>${escapeHtml(hostname)}</strong> could not be measured — ${pagesCrawled === 0 ? "no pages were crawled" : `only ${pagesCrawled} page${pagesCrawled === 1 ? " was" : "s were"} readable`}. <strong>This is not a score of zero</strong>, it is no score: the report sets out what was and was not readable.`;

  const text = [
    `Your ${BRAND} scan of ${hostname} is ready.`,
    "",
    `Score: ${scoreLine}`,
    `Pages crawled: ${pagesCrawled}${pagesFailed > 0 ? ` (${pagesFailed} failed)` : ""}`,
    "",
    // "crawled 1 page and" — singular matters: the one-page case is the common
    // one for a small business site, and "1 pages" reads as careless software.
    `We crawled ${pagesCrawled} page${pagesCrawled === 1 ? "" : "s"} and found ${ranked.length} thing${ranked.length === 1 ? "" : "s"} worth fixing. Most serious first:`,
    "",
    ...(shown.length > 0
      ? shown.map((f) => `- [${f.severity}] ${f.message}`)
      : ["  Nothing was recorded, which usually means the crawl could not reach"]),
    ...(held > 0 ? [`  ...plus ${held} more in the full report.`] : []),
    "",
    "Open the full report:",
    reportUrl,
    "",
    "A score is not a promise. We describe issues we can verify from a page,",
    "which is not a guarantee of how Google will rank you. Domain authority,",
    "content and backlinks are not things a crawler can read, so this report",
    "does not pretend to measure them.",
    "",
    "Every finding names the page and the check that produced it, so you can",
    "verify it rather than take our word for it.",
    "",
    marketingOptIn
      ? "You asked for this report and also signed up for product email, so we may write from time to time about how your site is doing."
      : "You asked for this report, which is why it arrived. You are not signed up for product email, so this is the only message you will get.",
    "",
    `— ${BRAND}, made by ${COMPANY}`,
  ].join("\n");

  const findingsBlock = shown.length
    ? `<h2 style="margin:28px 0 10px;font-size:15px;font-weight:700;color:${C.text};">What we found</h2>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 ${held > 0 ? "6px" : "24px"};">
    ${shown
      .map(
        (f) => `<tr><td style="padding:9px 0;border-bottom:1px solid ${C.inset};font-size:14px;line-height:1.55;color:${C.text};">
      <span style="display:inline-block;min-width:78px;font-size:11px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:${C.muted};">${escapeHtml(f.severity)}</span>${escapeHtml(f.message)}
    </td></tr>`,
      )
      .join("")}
  </table>
  ${held > 0 ? `<p style="margin:0 0 24px;font-size:13px;color:${C.muted};">Plus ${held} more in the full report.</p>` : ""}`
    : note(
        "Nothing was recorded on this run. That usually means the crawl could not reach enough of the site to judge it — the report explains exactly what it did and did not read.",
        "warn",
      );

  const body = `
  ${note(summary)}
  ${findingsBlock}
  ${button("Open the full report", reportUrl)}
  <p style="margin:0 0 14px;font-size:14px;line-height:1.6;color:${C.muted};">
    A score is not a promise. We describe issues we can verify from a page, which
    is not a guarantee of how Google will rank you — backlinks, content and domain
    authority are not things a crawler can read, so this report does not pretend
    to measure them.
  </p>
  <p style="margin:0;font-size:14px;line-height:1.6;color:${C.muted};">
    Every finding names the page and the check that produced it, so you can verify
    it rather than take our word for it.
  </p>`;

  return {
    to,
    // Both halves carry the finding count, because the subject line is often all
    // the recipient sees before deciding whether to open it.
    subject: `Your ${BRAND} scan of ${hostname}: ${scoreLine}, ${ranked.length} issue${ranked.length === 1 ? "" : "s"}`,
    html: shell({
      preheader: `${hostname} scored ${scoreLine}. ${ranked.length} issue${ranked.length === 1 ? "" : "s"} to fix.`,
      brand: BRAND,
      heading: "Your scan is ready",
      body,
      // Deliberately never contains the word "unsubscribe": the report is not a
      // subscription and inventing an opt-out teaches people to distrust the
      // sender. Marketing consent is stated as a fact instead.
      footnote:
        `You asked for this report, which is why it arrived. It is not a mailing list.` +
        (marketingOptIn
          ? " You also asked for product email, so we may write about your site's performance and you can stop that from any message."
          : " You are not signed up for product email, so this is the only one.") +
        ` Sent by ${escapeHtml(COMPANY)}.`,
    }),
    text,
  };
}

export { FINDINGS_SHOWN };