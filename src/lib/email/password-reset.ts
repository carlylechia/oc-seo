import { BRAND, COMPANY, CONTACT_EMAIL } from "@/lib/brand";
import { shell, button, urlBlock, note, row, escapeHtml, EMAIL_COLOURS as C } from "./template";

/**
 * The "reset your password" email.
 *
 * Transactional: the person asked. Sent only when the address belongs to an
 * account, which leaks nothing because the *request* endpoint already returns an
 * identical response either way.
 *
 * ## Why this one is written the way it is
 *
 * A reset email is the most phishable message a product sends, because the
 * attacker does not need the link to work — they need the victim to panic. So
 * this template is the shortest of the three and it deliberately avoids every
 * pressure technique:
 *
 * - No urgency. No "your account will be deleted in 24 hours". There is no such
 *   timer and implying one is how people learn to distrust real warnings.
 * - No "we detected unusual activity". There is no anomaly detection, so saying
 *   it would be inventing a capability to look more legitimate.
 * - The URL is shown as text as well as a button, because the single most
 *   effective defence against a credential-phishing link is being able to read
 *   the destination before clicking it. Hiding it would be actively harmful here.
 * - It says what happens if it was not them, which is nothing.
 *
 * `url` is Better Auth's own `/reset-password/<token>?callbackURL=...` link,
 * passed in rather than built here, so token handling stays in one place.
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
  const greeting = name ? `Hi ${name},` : "Hi,";
  const where = requestIp ? ` It came from ${requestIp}.` : "";

  const text = [
    greeting,
    "",
    `Someone asked to reset the ${BRAND} password for ${to}.${where}`,
    "",
    "Use this link to choose a new one. It works once, and expires in one hour:",
    "",
    url,
    "",
    "If that was not you, ignore this email. Nothing has changed and nobody needs",
    "the link — your existing password still works.",
    "",
    `If you did not request this and want to be sure, reply to this email or write`,
    `to ${CONTACT_EMAIL} and we will tell you when the account was last signed in.`,
    "",
    `— ${BRAND}, made by ${COMPANY}`,
  ].join("\n");

  const body = `
  <p style="margin:0 0 18px;font-size:15px;line-height:1.6;color:${C.text};">${escapeHtml(greeting)}</p>
  <p style="margin:0 0 18px;font-size:15px;line-height:1.6;color:${C.muted};">
    Someone asked to reset the password for <strong style="color:${C.text};">${escapeHtml(to)}</strong>.${escapeHtml(where)}
    If that was them, use the button below.
  </p>
  ${button("Choose a new password", url)}
  <p style="margin:0 0 8px;font-size:13px;color:${C.muted};font-weight:600;">Or paste this address into your browser:</p>
  ${urlBlock(url)}
  <p style="margin:0 0 18px;font-size:14px;line-height:1.6;color:${C.muted};">
    It works once and expires in an hour.
  </p>
  ${note(
    `If this was <strong>not</strong> you: ignore this email and nothing happens. Your password still works, and nobody needs this link. If you would rather be certain, ask us at ${escapeHtml(CONTACT_EMAIL)} and we will tell you when the account was last used.`,
  )}`;

  return {
    to,
    subject: `Reset your ${BRAND} password`,
    html: shell({
      preheader: `A password reset was requested for ${to}. If it was not you, ignore this.`,
      brand: BRAND,
      heading: "Reset your password",
      body,
      footnote: `This link can be used once and stops working in an hour. We will never ask for your password by email. · ${escapeHtml(COMPANY)}`,
    }),
    text,
  };
}