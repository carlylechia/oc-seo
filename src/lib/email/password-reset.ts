import { BRAND, COMPANY } from "@/lib/brand";
import { escapeHtml } from "./scan-report";

/**
 * The "reset your password" email.
 *
 * Transactional, like the scan report: the person asked for it. Sent only when
 * the address belongs to an account, which is fine for enumeration because the
 * *request* endpoint already returns an identical response either way.
 *
 * The body is deliberately plain and short. A reset email is the most
 * phishable message a product sends, because the attacker does not need the link
 * to work — they need the victim to panic. So this one says exactly what
 * happened, gives one link, and tells them what to do if it wasn't them. No
 * urgency, no countdowns, no "your account will be deleted in 24 hours".
 *
 * `url` is Better Auth's own `/reset-password/<token>?callbackURL=...` link. It
 * is passed in rather than built here so the token handling stays in one place.
 */
export function buildPasswordReset({
  to,
  name,
  url,
  requestIp,
}: {
  to: string;
  name: string;
  url: string;
  /** Where the request came from, shown so a stranger recognises it. */
  requestIp?: string;
}) {
  const safeUrl = escapeHtml(url);
  const greeting = name ? `Hi ${escapeHtml(name)},` : "Hi,";

  const text = [
    greeting,
    "",
    `Someone asked to reset the ${BRAND} password for ${to}.`,
    "",
    `Use this link to choose a new one. It works once, and expires in one hour:`,
    "",
    url,
    "",
    "If that was not you, ignore this email. Nothing has changed and nobody",
    "needs the link — your password still works.",
    "",
    `If you did not request this, you can see the sign-in history or ask us to`,
    `revoke every session at hello@techiadigital.com.`,
    "",
    `— ${BRAND}, made by ${COMPANY}`,
  ].join("\n");

  const html = `<!doctype html>
<html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Reset your ${escapeHtml(BRAND)} password</title></head>
<body style="margin:0;padding:0;background:#0b0d12;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">Someone asked to reset the password for this address. If it was not them, ignore this email.</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0b0d12;padding:32px 16px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#141821;border:1px solid #262d3a;border-radius:12px;padding:32px;">
        <tr><td>
          <p style="margin:0 0 20px;font-size:13px;letter-spacing:0.06em;text-transform:uppercase;color:#8b95a8;">${escapeHtml(BRAND)}</p>
          <h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:#e7eaf0;">Reset your password</h1>
          <p style="margin:0 0 20px;font-size:15px;line-height:1.6;color:#e7eaf0;">${greeting}</p>
          <p style="margin:0 0 20px;font-size:15px;line-height:1.6;color:#8b95a8;">
            Someone asked to reset the password for <strong style="color:#e7eaf0;">${escapeHtml(to)}</strong>.
            Use the button below to choose a new one. It works once and expires in one hour.
          </p>
          <p style="margin:0 0 28px;">
            <a href="${safeUrl}" style="display:inline-block;background:#5b8cff;color:#06101f;font-size:15px;font-weight:600;padding:13px 24px;border-radius:9px;text-decoration:none;">Choose a new password</a>
          </p>
          <p style="margin:0 0 8px;font-size:13px;line-height:1.6;color:#8b95a8;">
            If the button does not work, paste this into your browser:
          </p>
          <p style="margin:0 0 28px;font-size:13px;line-height:1.6;word-break:break-all;">
            <a href="${safeUrl}" style="color:#8ab0ff;">${safeUrl}</a>
          </p>
          <p style="margin:0 0 20px;padding:14px 16px;background:#1b202b;border:1px solid #262d3a;border-radius:9px;font-size:14px;line-height:1.6;color:#e7eaf0;">
            <strong>If this was not you,</strong> ignore this email. Nothing has changed and
            nobody needs the link — the current password still works.
          </p>
          ${
            requestIp
              ? `<p style="margin:0 0 20px;font-size:12px;line-height:1.6;color:#8b95a8;">Requested from ${escapeHtml(requestIp)}. If that is not you or someone at your company, tell us.</p>`
              : ""
          }
          <p style="margin:0;font-size:12px;line-height:1.6;color:#8b95a8;">
            Need help? Reply to this email or write to hello@techiadigital.com.
          </p>
        </td></tr>
      </table>
      <p style="margin:16px 0 0;font-size:12px;color:#6b7488;">${escapeHtml(BRAND)} · made by ${escapeHtml(COMPANY)}</p>
    </td></tr>
  </table>
</body></html>`;

  return {
    to,
    subject: `Reset your ${BRAND} password`,
    html,
    text,
  };
}