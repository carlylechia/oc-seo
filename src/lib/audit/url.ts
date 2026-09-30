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

  // Collapse duplicate slashes, then strip a trailing slash.
  url.pathname = url.pathname.replace(/\/{2,}/g, "/");

  // The WHATWG URL parser forces an empty pathname back to "/", so the root
  // slash has to be removed from the serialised string rather than from
  // `pathname`. Without this the root page would normalise to
  // "https://example.com/" and never match `toOrigin`.
  const serialised = url.toString();
  if (serialised.endsWith("/")) {
    return serialised.slice(0, -1);
  }
  return serialised;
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
 * Strip a leading locale segment so path patterns can match regardless of
 * whether the site is multilingual.
 *
 * Without this, a rule anchored on `/category/` silently stops matching on
 * `https://example.com/en/category/...`, which is how your own blog URLs are
 * shaped — the crawler's skip-list was missing every localised archive.
 */
export function stripLocalePrefix(pathname: string): string {
  // The lookahead validates the segment without consuming the rest of the path,
  // so we can slice off exactly the locale segment. It requires exactly two
  // letters (optionally plus a region), so `/enquiries` is not a locale but
  // `/en/about` and `/en-gb/tag/seo` are.
  const match = /^\/[a-z]{2}(?:[-_][a-z]{2,4})?(?=\/|$)/i.exec(pathname);
  if (!match) return pathname;

  const rest = pathname.slice(match[0].length);
  return rest === "" ? "/" : rest;
}

/** Path segments that mark a listing page rather than a content page. */
const ARCHIVE_SEGMENTS = new Set([
  "tag",
  "tags",
  "category",
  "categories",
  "author",
  "authors",
  "user",
  "profile",
  "archive",
]);

/** Split a path into its segments, locale prefix removed. */
function pathSegments(pathname: string): string[] {
  return stripLocalePrefix(pathname)
    .toLowerCase()
    .split("/")
    .filter(Boolean);
}

/**
 * True when any segment marks the page as an archive/listing.
 *
 * Segment matching rather than a regex anchored at the start, because real
 * sites nest these under a section prefix: `techiadigital.com/en/blog/author/chia`.
 */
function hasArchiveSegment(pathname: string): boolean {
  return pathSegments(pathname).some((segment) => ARCHIVE_SEGMENTS.has(segment));
}

/**
 * Registerable-host approximation: returns true for paths that are almost
 * always boilerplate rather than real content. Used to avoid crawling
 * pagination, archives and date pages into the hundreds.
 */
export function isLikelyNonContentPath(pathname: string): boolean {
  const path = stripLocalePrefix(pathname).toLowerCase();

  // Archive listings, wherever they are nested.
  if (hasArchiveSegment(pathname)) return true;

  return [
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
  ].some((pattern) => pattern.test(path));
}

/**
 * True for archive and listing pages — author, category and tag indexes.
 *
 * These pages are *expected* to have little body copy; they are lists of links.
 * Applying the thin-content rule to them produces noise that erodes trust in
 * the whole report, so rules consult this and stand down.
 */
export function isArchivePage(url: string): boolean {
  try {
    return hasArchiveSegment(new URL(url).pathname);
  } catch {
    return false;
  }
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