import { BRAND, COMPANY } from "@/lib/brand";
import { escapeHtml } from "./scan-report";

/**
 * The "someone asked to upgrade" notification.
 *
 * Goes to the operator, not the customer: until checkout exists, an upgrade
 * request is a human handoff — a human verifies payment by invoice,
 * bank transfer or manual checkout link, then moves the plan with
 * `npm run plans:set`. The customer is told to expect that email because a
 * request answered by an invoice is the honest interim, and the alternative
 * is pretending a plan changes itself.
 *
 * Copy is short and factual. Nothing here threatens, nothing expires, and the
 * requested plan is restated so the operator answers the right question.
 */
export function buildUpgradeRequest({
  to,
  fromEmail,
  fromName,
  requestedPlan,
  note,
}: {
  to: string;
  fromEmail: string;
  fromName: string;
  requestedPlan: string;
  note?: string;
}) {
  const text = [
    fromName ? `${fromName} <${fromEmail}> asked to upgrade.` : `${fromEmail} asked to upgrade.`,
    "",
    `Requested plan: ${requestedPlan}`,
    note ? `Their note: ${note}` : "(No note given.)",
    "",
    "Verify payment through the channel you agreed, then move the plan:",
    "",
    `  npm run plans:set -- ${fromEmail} <trial|personal|agency>`,
    "",
    "Until checkout exists, this email *is* the upgrade mechanism.",
    "",
    `— ${BRAND}, made by ${COMPANY}`,
  ].join("\n");

  const row = (label: string, value: string) =>
    `<tr><td style="padding:6px 0;color:#8b95a8;font-size:14px;width:140px;vertical-align:top;">${escapeHtml(label)}</td>` +
    `<td style="padding:6px 0;color:#e7eaf0;font-size:14px;">${value}</td></tr>`;

  const html = `<!doctype html>
<html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Upgrade request</title></head>
<body style="margin:0;padding:0;background:#0b0d12;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(fromEmail)} asked for ${escapeHtml(requestedPlan)}.</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0b0d12;padding:32px 16px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#141821;border:1px solid #262d3a;border-radius:12px;padding:32px;">
        <tr><td>
          <p style="margin:0 0 20px;font-size:13px;letter-spacing:0.06em;text-transform:uppercase;color:#8b95a8;">${escapeHtml(BRAND)}</p>
          <h1 style="margin:0 0 20px;font-size:22px;line-height:1.3;color:#e7eaf0;">Upgrade request</h1>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
            ${row("From", `${escapeHtml(fromName || "—")} &lt;${escapeHtml(fromEmail)}&gt;`)}
            ${row("Requested plan", `<strong>${escapeHtml(requestedPlan)}</strong>`)}
            ${row("Note", note ? escapeHtml(note).replace(/\n/g, "<br>") : "<em style='color:#8b95a8;'>(none given)</em>")}
          </table>
          <p style="margin:20px 0 0;font-size:14px;line-height:1.6;color:#8b95a8;">
            Verify payment, then move the plan on the server:<br>
            <code style="display:inline-block;margin-top:8px;padding:8px 12px;background:#1b202b;border:1px solid #262d3a;border-radius:8px;color:#e7eaf0;font-size:13px;">npm run plans:set -- ${escapeHtml(fromEmail)} &lt;trial|personal|agency&gt;</code>
          </p>
        </td></tr>
      </table>
      <p style="margin:16px 0 0;font-size:12px;color:#6b7488;">${escapeHtml(BRAND)} · made by ${escapeHtml(COMPANY)}</p>
    </td></tr>
  </table>
</body></html>`;

  return {
    to,
    subject: `Upgrade request — ${fromEmail} (${requestedPlan})`,
    html,
    text,
  };
}
