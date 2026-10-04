/**
 * Email templates.
 *
 * ## Why this file exists
 *
 * Three very different messages used to each hand-build their own HTML. That is
 * how you end up with three slightly different brand colours, two different
 * button styles, and one email whose footer says a different company than the
 * other two. Every template goes through `shell()` here, so the frame is
 * written once and a template only supplies its middle.
 *
 * ## Why the frame is *inline* CSS, and only that
 *
 * Mail clients strip `<style>`, ignore `class`, and disagree about almost
 * everything else. A stylesheet-based email renders correctly in exactly one
 * client — usually the one the author tested in. So the frame is inline styles
 * on every element, and `shell()` is the only place that knows the colour
 * palette.
 *
 * ## Why it is light
 *
 * These templates were written during the dark era of the product and still
 * carried `#0b0d12` backgrounds while the product itself is bright and white.
 * That is not a cosmetic nit: the first thing a customer sees in their inbox
 * is the brand, and an email that looks like a different product than the site
 * it came from reads as a phishing attempt to anyone paying attention. The
 * palette below is the same one `globals.css` uses.
 */

/** Matches `--surface`, `--surface-2`, `--border`, `--text`, `--muted`. */
const C = {
  page: "#f4f6fb",
  card: "#ffffff",
  inset: "#f8fafc",
  border: "#e2e8f0",
  borderStrong: "#cbd5e1",
  text: "#0f172a",
  muted: "#5b6b82",
  accent: "#2b5ce6",
  accentInk: "#ffffff",
  warn: "#b45309",
  warnBg: "#fffbeb",
  warnBorder: "#fde68a",
} as const;

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * The shared frame: preheader, brand line, card, footer.
 *
 * The preheader (`display:none; max-height:0`) is not decoration. Without it,
 * inbox list view shows the first visible line — which for these templates is
 * "Techia SEO" on every single email, so a customer with five of ours in their
 * inbox sees five identical rows. Each template passes something specific.
 */
export function shell(opts: {
  preheader: string;
  brand: string;
  heading: string;
  body: string;
  /** Small print under the footer, e.g. why this was sent or how to stop it. */
  footnote?: string;
}): string {
  const { preheader, brand, heading, body, footnote } = opts;

  return `<!doctype html>
<html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(heading)}</title></head>
<body style="margin:0;padding:0;background:${C.page};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;-webkit-text-size-adjust:100%;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheader)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.page};padding:32px 16px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:${C.card};border:1px solid ${C.border};border-radius:14px;padding:32px;">
        <tr><td>
          <p style="margin:0 0 22px;font-size:13px;letter-spacing:0.06em;text-transform:uppercase;color:${C.muted};font-weight:600;">${escapeHtml(brand)}</p>
          <h1 style="margin:0 0 20px;font-size:22px;line-height:1.3;color:${C.text};font-weight:700;">${escapeHtml(heading)}</h1>
          ${body}
        </td></tr>
      </table>
      ${footnote ? `<p style="margin:16px 0 0;max-width:560px;font-size:12px;line-height:1.6;color:${C.muted};">${footnote}</p>` : ""}
    </td></tr>
  </table>
</body></html>`;
}

/** A primary call-to-action button. `label` and `url` are both escaped here. */
export function button(label: string, url: string): string {
  return `<p style="margin:0 0 24px;">
  <a href="${escapeHtml(url)}" style="display:inline-block;background:${C.accent};color:${C.accentInk};font-size:15px;font-weight:600;padding:13px 24px;border-radius:10px;text-decoration:none;">${escapeHtml(label)}</a>
</p>`;
}

/**
 * A URL shown as text rather than only as a link.
 *
 * Not redundancy. Long expiry links get wrapped by some clients and, more
 * importantly, a person who wants to be certain of the destination before
 * clicking needs to be able to read it. This is the single most common vector
 * in credential phishing, so the one message where hiding the URL would be
 * actively harmful is the one that shows it.
 */
export function urlBlock(url: string): string {
  return `<div style="margin:0 0 20px;padding:14px 16px;background:${C.inset};border:1px solid ${C.border};border-radius:10px;font-size:13px;line-height:1.6;color:${C.text};word-break:break-all;">${escapeHtml(url)}</div>`;
}

/** A callout for something the recipient must not miss. */
export function note(text: string, tone: "warn" | "info" = "info"): string {
  const bg = tone === "warn" ? C.warnBg : C.inset;
  const border = tone === "warn" ? C.warnBorder : C.border;
  const colour = tone === "warn" ? C.warn : C.text;
  return `<p style="margin:0 0 20px;padding:14px 16px;background:${bg};border:1px solid ${border};border-radius:10px;font-size:14px;line-height:1.6;color:${colour};">${text}</p>`;
}

/** A bordered data row, for the operator-facing templates. */
export function row(label: string, value: string): string {
  return `<tr><td style="padding:8px 0;color:${C.muted};font-size:14px;width:140px;vertical-align:top;">${escapeHtml(label)}</td>` +
    `<td style="padding:8px 0;color:${C.text};font-size:14px;">${value}</td></tr>`;
}

export const EMAIL_COLOURS = C;