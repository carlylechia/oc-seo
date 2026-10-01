/**
 * Logo and wordmark.
 *
 * Inline SVG rather than an image file, for three reasons: it inherits
 * `currentColor` so the same component works in the dark app header and on the
 * light marketing pages, it costs no extra request, and it stays sharp at any
 * size without a retina asset.
 *
 * The mark is a stylised audit bar chart with a check: bars standing at
 * different heights read as "site structure" without needing a magnifying
 * glass, and the tick is the payoff — the tool that tells you what to do, not
 * just what is wrong.
 */

import { BRAND } from "@/lib/brand";

/** Dimensions of the mark alone, without the wordmark. */
export const LOGO_SIZE = 32;

export function LogoMark({
  size = LOGO_SIZE,
  title = "Techia SEO",
}: {
  size?: number;
  /** Accessible name. Omit when the wordmark is already adjacent. */
  title?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      role={title ? "img" : "presentation"}
      aria-hidden={title ? undefined : true}
      aria-label={title}
    >
      {title ? <title>{title}</title> : null}
      {/* Rounded square plate, so the mark holds up on a light background. */}
      <rect width="32" height="32" rx="8" fill="var(--accent)" />
      {/* Three audit bars of increasing height. */}
      <rect x="8" y="17" width="3.5" height="8" rx="1.75" fill="#fff" opacity="0.55" />
      <rect x="14.25" y="12" width="3.5" height="13" rx="1.75" fill="#fff" opacity="0.8" />
      <rect x="20.5" y="7" width="3.5" height="18" rx="1.75" fill="#fff" />
    </svg>
  );
}

/** Mark plus wordmark. The default way to identify the product. */
export function Logo({
  size = LOGO_SIZE,
  href = "/",
}: {
  size?: number;
  href?: string | null;
}) {
  const label = `${BRAND} — home`;

  const content = (
    <span className="logo">
      <LogoMark size={size} />
      <span className="logo-word">Techia&nbsp;SEO</span>
    </span>
  );

  // `href={null}` renders the logo without a link, which is what you want when
  // it already sits inside one (e.g. a header that is itself the home link).
  if (href === null) return content;

  return (
    <a href={href} className="logo-link" aria-label={label}>
      {content}
    </a>
  );
}
