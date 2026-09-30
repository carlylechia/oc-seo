/**
 * URL handling for the crawler.
 *
 * The important property here is `normalizeUrl`: two URLs that address the
 * same resource must produce the same string, or the crawl will treat one
 * page as many and every site-wide rule (duplicate titles, orphan detection,
 * inbound link counts) will produce wrong answers.
 */

export const TRACKING_PARAMS = [
  // Google Analytics / Tag Manager
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "utm_id",
  "utm_source_platform",
  "utm_creative_format",
  "utm_marketing_tactic",
  "gclid",
  "gclsrc",
  "dclid",
  "gbraid",
  "wbraid",
  // Meta / Microsoft / Snap
  "fbclid",
  "msclkid",
  "ttclid",
  "twclid",
  "igshid",
  "li_fat_id",
  "mc_cid",
  "mc_eid",
] as const;

const TRACKING_PARAM_SET = new Set<string>(TRACKING_PARAMS);

/**
 * Normalise a URL so equivalent URLs compare equal.
 *
 * - Forces https:// so http/https variants of the same page collapse
 * - Lowercases the host, strips `www.`
 * - Removes the fragment
 * - Drops tracking params, sorts the rest for stable ordering
 * - Strips a trailing slash except on the root
 * - Collapses duplicate slashes in the path
 *
 * Returns null when the input is not a valid absolute or relative URL.
 */
export function normalizeUrl(input: string, base?: string): string | null {
  const raw = input.trim();
  if (!raw) return null;

  // Skip non-navigational schemes that routinely appear in href attributes.
  if (/^(mailto:|tel:|javascript:|data:|sms:|ftp:|#)/i.test(raw)) return null;

  let url: URL;
  try {
    url = new URL(raw, base);
  } catch {
    return null;
  }

  // Only crawl web pages, not files we cannot meaningfully analyse.
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;

  // http -> https. Most sites redirect anyway; collapsing them here means we
  // do not report "duplicate content" for a protocol variant.
  url.protocol = "https:";

  url.hostname = url.hostname.toLowerCase().replace(/^www\./, "");
  // Strip default ports; 443 is implicit on https.
  url.port = "";
  url.hash = "";

  // Drop tracking params, keep meaningful ones (p, id, page, q...) sorted.
  const kept: [string, string][] = [];
  for (const [key, value] of url.searchParams) {
    if (!TRACKING_PARAM_SET.has(key.toLowerCase())) kept.push([key, value]);
  }
  kept.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  url.search = "";
  for (const [key, value] of kept) url.searchParams.append(key, value);

  // Collapse duplicate slashes, drop a trailing slash except at root.
  url.pathname = url.pathname.replace(/\/{2,}/g, "/");
  if (url.pathname.length > 1 && url.pathname.endsWith("/")) {
    url.pathname = url.pathname.slice(0, -1);
  }

  return url.toString();
}

/**
 * The bare origin of a URL, e.g. "https://techiadigital.com".
 * Used as the Site identity so we treat www and apex as one site.
 */
export function toOrigin(input: string): string | null {
  try {
    const url = new URL(input);
    return `https://${url.hostname.toLowerCase().replace(/^www\./, "")}`;
  } catch {
    return null;
  }
}

/** True when `url` is on the same site as `origin`. */
export function isSameSite(url: string, origin: string): boolean {
  try {
    return toOrigin(url) === toOrigin(origin);
  } catch {
    return false;
  }
}

/**
 * True when `url` sits under `origin`'s path prefix.
 * Distinguishes internal links from links to other pages on your own domain
 * that are not actually part of the audited section (e.g. /blog vs /docs).
 */
export function isUnderPath(url: string, origin: string): boolean {
  try {
    const target = new URL(url);
    const base = new URL(origin);
    if (toOrigin(url) !== toOrigin(origin)) return false;
    return target.pathname.startsWith(base.pathname === "/" ? "/" : base.pathname);
  } catch {
    return false;
  }
}

/**
 * Registerable-host approximation: returns true for paths that are almost
 * always boilerplate rather than real content. Used to avoid crawling
 * pagination and date archives into the hundreds.
 */
export function isLikelyNonContentPath(pathname: string): boolean {
  return [
    /^\/tag\//i,
    /^\/category\//i,
    /^\/author\//i,
    /^\/page\/\d+/i,
    /^\/\d{4}\/\d{2}/i,
    /^\/\d{4}\/\d{2}\/\d{2}/i,
    /^\/search/i,
    /^\/cart\b/i,
    /^\/checkout\b/i,
    /^\/account\b/i,
    /^\/login\b/i,
    /^\/register\b/i,
    /^\/wp-admin/i,
    /^\/wp-json/i,
    /^\/feed\b/i,
    /^\/rss\b/i,
  ].some((pattern) => pattern.test(pathname));
}

/**
 * Build a URL from a sitemap <loc> or robots.txt Sitemap: directive.
 * Sitemaps are a top-level index that can itself be a sitemap index.
 */
export function safeAbsolute(href: string, base: string): string | null {
  try {
    return new URL(href, base).toString();
  } catch {
    return null;
  }
}