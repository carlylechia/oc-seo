import { BRAND, COMPANY } from "@/lib/brand";
import { shell, row, note, escapeHtml, EMAIL_COLOURS as C } from "./template";

/**
 * The "someone asked to upgrade" notification.
 *
 * This one goes to the operator, not the customer. Until checkout exists an
 * upgrade is a human handoff: a human verifies payment, then moves the plan in
 * the admin console (which also closes the request) or runs `plans:set`.
 *
 * ## What changed when the admin console landed
 *
 * The instruction this email used to end with — a `plans:set` command line — is
 * no longer the only way, and telling the operator to use the terminal when
 * there is a button in front of them is how a queue goes unworked. It now leads
 * with the queue. The command stays, because it is still the right tool for a
 * customer who cannot sign in.
 *
 * ## Copy
 *
 * Short and factual. Nothing threatens, nothing expires, and the requested tier
 * is restated so the operator answers the right question. The email is the
 * *notification*; the `UpgradeRequest` row is the record, and this message must
 * stay true even if the row is worked three days later.
 */
export function buildUpgradeRequest({
  to,
  fromEmail,
  fromName,
  requestedPlan,
  planId,
  note: customerNote,
}: {
  to: string;
  fromEmail: string;
  fromName: string;
  requestedPlan: string;
  /** The raw tier id, so the operator can match it against the queue. */
  planId?: string;
  note?: string;
}) {
  const who = fromName ? `${fromName} <${fromEmail}>` : fromEmail;

  const text = [
    `${who} asked to move to a different plan.`,
    "",
    `Requested: ${requestedPlan}${planId && planId !== requestedPlan ? ` (${planId})` : ""}`,
    customerNote ? `Their note: ${customerNote}` : "(No note given.)",
    "",
    "Work it in the admin console, where approving moves the plan and closes",
    "the request in one step:",
    "",
    "  /admin/requests",
    "",
    "Approving does not take payment — verify that has happened first. For a",
    "customer who cannot sign in, the terminal equivalent is:",
    "",
    `  npm run plans:set -- ${fromEmail} <trial|personal|agency>`,
    "",
    `— ${BRAND}, made by ${COMPANY}`,
  ].join("\n");

  const body = `
  <p style="margin:0 0 18px;font-size:15px;line-height:1.6;color:${C.text};">
    <strong>${escapeHtml(who)}</strong> asked to move plan.
  </p>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 22px;">
    ${row("Requested", `<strong>${escapeHtml(requestedPlan)}</strong>`)}
    ${row("From", `${escapeHtml(fromEmail)}`)}
    ${row(
      "Their note",
      customerNote
        ? escapeHtml(customerNote).replace(/\n/g, "<br>")
        : `<span style="color:${C.muted};">(none given)</span>`,
    )}
  </table>
  ${note(
    `Work it in <strong>/admin/requests</strong>. Approving moves their plan to the tier they asked for and closes the request in one step.`,
  )}
  ${note(
    `Approving does <strong>not</strong> take payment — confirm that has happened before you approve. For a customer who cannot sign in, use <code>npm run plans:set -- ${escapeHtml(fromEmail)} &lt;tier&gt;</code> from the terminal.`,
    "warn",
  )}`;

  return {
    to,
    subject: `Plan request — ${fromEmail} (${requestedPlan})`,
    html: shell({
      preheader: `${fromEmail} asked to move to ${requestedPlan}.`,
      brand: BRAND,
      heading: "Plan request",
      body,
      footnote: `Sent because a customer asked to change plan. Reply to them at ${escapeHtml(fromEmail)} once it is done. · ${escapeHtml(COMPANY)}`,
    }),
    text,
  };
}