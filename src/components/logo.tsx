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

import Link from "next/link";
import { BRAND } from "@/lib/brand";

/** Dimensions of the mark alone, without the wordmark. */
export const LOGO_SIZE = 32;

export function LogoMark({
  size = LOGO_SIZE,
  title,
}: {
  size?: number;
  /**
   * Accessible name for the mark *on its own*.
   *
   * Pass `null` when a wordmark sits next to it — which is the normal case. The
   * wordmark already names the product, and this previously defaulted to
   * "teChia SEO", so a screen reader announced the logo as
   * "teChia SEO teChia SEO": once from the SVG's `<title>` and again from the
   * visible text. The default is now `undefined` (decorative), so forgetting to
   * opt in produces silence rather than a stutter.
   */
  title?: string | null;
}) {
  const labelled = typeof title === "string" && title.length > 0;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      role={labelled ? "img" : undefined}
      aria-hidden={labelled ? undefined : true}
      aria-label={labelled ? title : undefined}
      focusable="false"
    >
      {labelled ? <title>{title}</title> : null}
      {/* Rounded square plate, so the mark holds up on a light background. */}
      <rect width="32" height="32" rx="8" fill="var(--accent)" />
      {/* Three audit bars of increasing height. */}
      <rect x="8" y="17" width="3.5" height="8" rx="1.75" fill="#fff" opacity="0.55" />
      <rect x="14.25" y="12" width="3.5" height="13" rx="1.75" fill="#fff" opacity="0.8" />
      <rect x="20.5" y="7" width="3.5" height="18" rx="1.75" fill="#fff" />
    </svg>
  );
}

/**
 * Mark plus wordmark. The default way to identify the product.
 *
 * Uses `next/link`, not a bare `<a>`. A bare anchor triggers a full document
 * load: the browser discards the client-side router, re-downloads the JS
 * bundles and re-runs every mount effect. For a signed-in user that is a visible
 * full-page flash on every logo press, and it is why navigation felt like the
 * site was "reloading" rather than moving between pages.
 */
export function Logo({
  size = LOGO_SIZE,
  href = "/",
}: {
  size?: number;
  /** `null` renders the logo without a link, for use inside another link. */
  href?: string | null;
}) {
  const content = (
    <span className="logo">
      {/* No title: the wordmark below names it. */}
      <LogoMark size={size} />
      <span className="logo-word">teChia&nbsp;SEO</span>
    </span>
  );

  if (href === null) return content;

  return (
    <Link href={href} className="logo-link">
      {content}
    </Link>
  );
}