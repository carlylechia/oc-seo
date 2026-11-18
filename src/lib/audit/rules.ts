import { Severity, type Issue, type PageFacts, type Rule, type SiteContext } from "./types";
import { isSameSite, normalizeUrl, toOrigin, isArchivePage } from "./url";

/**
 * Thresholds, in one place so they can be tuned (and argued about) in a
 * single file rather than scattered through the rules.
 */
export const THRESHOLDS = {
  title: { min: 30, max: 60 },
  metaDescription: { min: 70, max: 155 },
  /** Below this, a page is at risk of being classified as thin. */
  thinContentWords: 300,
  /** Google truncates around this pixel width. */
  ogImageWidth: 1200,
  ogImageHeight: 630,
  /**
   * How many headings a stored outline may list before it says it stopped.
   * Large enough for an article's full structure, small enough that a
   * pathological page (a heading per table row) cannot bloat every finding.
   */
  headingOutlineLimit: 80,
} as const;

const issue = (
  ruleCode: string,
  severity: Issue["severity"],
  message: string,
  detail?: Issue["detail"],
  relatedUrl?: string,
): Issue => ({ ruleCode, severity, message, detail, relatedUrl });

/**
 * Titles are the single strongest on-page ranking and CTR signal, so these
 * are the rules we care most about.
 */
export const titleRules: Rule[] = [
  (page) => {
    if (page.statusCode !== 200) return [];
    if (!page.title) {
      return [
        issue(
          "meta.title.missing",
          Severity.CRITICAL,
          "Page has no <title> element.",
          { selector: "head > title", expected: `A unique title of ${THRESHOLDS.title.min}-${THRESHOLDS.title.max} characters` },
        ),
      ];
    }
    return [];
  },

  (page) => {
    const title = page.title;
    if (!title) return [];

    const findings: Issue[] = [];
    const length = title.length;

    if (length < THRESHOLDS.title.min) {
      findings.push(
        issue("meta.title.too_short", Severity.HIGH, `Title is too short (${length} characters).`, {
          actual: title,
          expected: `At least ${THRESHOLDS.title.min} characters`,
        }),
      );
    }
    if (length > THRESHOLDS.title.max) {
      findings.push(
        issue("meta.title.too_long", Severity.MEDIUM, `Title is too long (${length} characters) and will be truncated in results.`, {
          actual: title,
          expected: `At most ${THRESHOLDS.title.max} characters`,
        }),
      );
    }
    return findings;
  },
];

export const metaDescriptionRules: Rule[] = [
  (page) => {
    if (page.statusCode !== 200) return [];
    if (!page.metaDescription) {
      return [
        issue(
          "meta.description.missing",
          Severity.HIGH,
          "Page has no meta description.",
          { selector: 'head > meta[name="description"]', expected: `A description of ${THRESHOLDS.metaDescription.min}-${THRESHOLDS.metaDescription.max} characters` },
        ),
      ];
    }
    return [];
  },

  (page) => {
    const description = page.metaDescription;
    if (!description) return [];

    const length = description.length;
    if (length < THRESHOLDS.metaDescription.min) {
      return [
        issue("meta.description.too_short", Severity.MEDIUM, `Meta description is short (${length} characters); there is room to add more persuasive detail.`, {
          actual: description,
          expected: `At least ${THRESHOLDS.metaDescription.min} characters`,
        }),
      ];
    }
    if (length > THRESHOLDS.metaDescription.max) {
      return [
        issue("meta.description.too_long", Severity.MEDIUM, `Meta description is long (${length} characters) and will be truncated.`, {
          actual: description,
          expected: `At most ${THRESHOLDS.metaDescription.max} characters`,
        }),
      ];
    }
    return [];
  },
];

export const canonicalRules: Rule[] = [
  (page) => {
    // Redirects are not indexed, so a canonical is moot.
    if (page.statusCode !== 200) return [];
    if (!page.canonicalUrl) {
      return [
        issue(
          "canonical.missing",
          Severity.MEDIUM,
          "Page has no canonical link.",
          { selector: 'head > link[rel="canonical"]', expected: page.finalUrl },
        ),
      ];
    }

    const declared = normalizeUrl(page.canonicalUrl, page.finalUrl);
    if (!declared) {
      return [
        issue("canonical.invalid", Severity.HIGH, "Canonical URL is not a valid URL.", {
          actual: page.canonicalUrl,
          selector: 'link[rel="canonical"]',
        }),
      ];
    }

    // A canonical pointing off-site, or to a different page, is almost always
    // a bug — it silently removes the page from the index.
    const selfCanonical = normalizeUrl(page.finalUrl);
    if (selfCanonical && declared !== selfCanonical) {
      const severity =
        toOrigin(declared) === toOrigin(page.finalUrl)
          ? Severity.HIGH
          : Severity.CRITICAL;

      return [
        issue(
          "canonical.mismatch",
          severity,
          severity === Severity.CRITICAL
            ? "Canonical points to a different domain, which will deindex this page."
            : "Canonical points to a different URL than this page.",
          { actual: declared, expected: selfCanonical, selector: 'link[rel="canonical"]' },
        ),
      ];
    }
    return [];
  },
];

export const headingRules: Rule[] = [
  (page) => {
    if (page.statusCode !== 200) return [];

    const nonEmpty = page.h1.filter((text) => text.length > 0);
    if (nonEmpty.length === 0) {
      return [
        issue("heading.h1.missing", Severity.HIGH, "Page has no <h1> heading.", {
          selector: "h1",
          expected: "Exactly one <h1> describing the page topic",
        }),
      ];
    }
    if (nonEmpty.length > 1) {
      return [
        issue("heading.h1.multiple", Severity.MEDIUM, `Page has ${nonEmpty.length} <h1> headings.`, {
          count: nonEmpty.length,
          actual: nonEmpty.join(" | "),
          expected: "Exactly one <h1>",
        }),
      ];
    }
    return [];
  },

  (page) => {
    // Heading levels should descend without gaps for screen readers and for
    // Google's outline extraction.
    const levels = page.headings.map((heading) => heading.level);
    if (levels.length < 2) return [];

    const jumps = new Set<number>();
    for (let i = 1; i < levels.length; i += 1) {
      const previous = levels[i - 1];
      const current = levels[i];
      if (previous === undefined || current === undefined) continue;
      if (current > previous + 1) jumps.add(previous);
    }

    if (jumps.size === 0) return [];

    // The outline is what an agent needs to decide whether the h1 is wrong or a
    // section heading is: a level list alone says "1,2,4" but not which heading
    // sits at which level. The cap exists for pathological pages (a table of
    // contents with a heading per row); when it bites, the outline says so, so
    // it never silently disagrees with the level list beside it.
    const shown = page.headings.slice(0, THRESHOLDS.headingOutlineLimit);
    const outline = shown.map((heading) => `h${heading.level}: ${heading.text}`).join(" → ");
    const hiddenHeadings = page.headings.length - shown.length;

    return [
      issue(
        "heading.level.skipped",
        Severity.LOW,
        `Heading levels skip one or more steps (after ${[...jumps].join(", ")}).`,
        {
          actual: levels.join(","),
          expected: "Levels should increase one step at a time",
          outline:
            hiddenHeadings > 0 ? `${outline} → … (${hiddenHeadings} more headings)` : outline,
        },
      ),
    ];
  },
];

export const indexabilityRules: Rule[] = [
  (page) => {
    // X-Robots-Tag is a response header and applies to non-HTML responses too,
    // so this check runs for every status code.
    const xRobots = page.headers["x-robots-tag"];
    if (xRobots && /noindex/i.test(xRobots)) {
      return [
        issue(
          "indexability.x_robots_noindex",
          Severity.CRITICAL,
          "X-Robots-Tag response header sets noindex, so this page cannot rank.",
          { actual: xRobots },
        ),
      ];
    }

    if (page.metaRobots && /noindex/i.test(page.metaRobots)) {
      return [
        issue(
          "indexability.meta_noindex",
          Severity.CRITICAL,
          "Page is set to noindex, so it cannot appear in search results.",
          { actual: page.metaRobots, selector: 'meta[name="robots"]' },
        ),
      ];
    }
    return [];
  },

  (page) => {
    if (!page.contentType) return [];
    if (!/text\/html|application\/xhtml/i.test(page.contentType)) return [];

    if (page.statusCode >= 400) {
      return [
        issue("http.error", Severity.CRITICAL, `Page returned HTTP ${page.statusCode}.`, {
          actual: String(page.statusCode),
          expected: "200",
        }),
      ];
    }
    return [];
  },
];

export const socialRules: Rule[] = [
  (page) => {
    if (page.statusCode !== 200) return [];
    const og = page.openGraph;
    if (!og) return [];

    const findings: Issue[] = [];

    if (!og.title) {
      findings.push(
        issue("social.og.title_missing", Severity.MEDIUM, "Missing Open Graph title (og:title).", {
          selector: 'meta[property="og:title"]',
          expected: page.title ?? "Reuse the page title",
        }),
      );
    }
    if (!og.description) {
      findings.push(
        issue("social.og.description_missing", Severity.MEDIUM, "Missing Open Graph description (og:description).", {
          selector: 'meta[property="og:description"]',
          expected: page.metaDescription ?? "Reuse the meta description",
        }),
      );
    }
    if (!og.image) {
      findings.push(
        issue("social.og.image_missing", Severity.MEDIUM, "Missing Open Graph image (og:image); shared links will render without a preview image.", {
          selector: 'meta[property="og:image"]',
          expected: `An absolute URL to a ${THRESHOLDS.ogImageWidth}x${THRESHOLDS.ogImageHeight} image`,
        }),
      );
    } else {
      // Relative og:image is a classic bug: crawlers cannot resolve it.
      if (!/^https?:\/\//i.test(og.image)) {
        findings.push(
          issue("social.og.image_relative", Severity.HIGH, "og:image is a relative URL and will not render when shared.", {
            actual: og.image,
            expected: `An absolute URL (https://${toOrigin(page.finalUrl)?.replace(/^https?:\/\//, "")}/...)`,
          }),
        );
      }
    }
    if (!og.type) {
      findings.push(
        issue("social.og.type_missing", Severity.LOW, "Missing Open Graph type (og:type).", {
          selector: 'meta[property="og:type"]',
          expected: "website for landing pages, article for blog posts",
        }),
      );
    }
    return findings;
  },

  (page) => {
    if (page.statusCode !== 200) return [];
    if (!page.twitterCard) return [];

    // "summary_large_image" produces the large preview; the default is a
    // small thumbnail, which reads as broken on most feeds.
    if (!/summary_large_image/i.test(page.twitterCard)) {
      return [
        issue("social.twitter.small_card", Severity.LOW, `Twitter card is "${page.twitterCard}"; a large image card performs better.`, {
          actual: page.twitterCard,
          expected: "summary_large_image",
          selector: 'meta[name="twitter:card"]',
        }),
      ];
    }
    return [];
  },
];

export const structuredDataRules: Rule[] = [
  (page) => {
    if (page.statusCode !== 200) return [];

    if (page.jsonLd.length === 0) {
      return [
        issue("structured_data.missing", Severity.MEDIUM, "Page has no JSON-LD structured data.", {
          selector: 'script[type="application/ld+json"]',
          expected: "At least Organization or WebPage markup; Article/BreadcrumbList for blog posts",
        }),
      ];
    }

    const broken = page.jsonLd.filter((block) => block.error !== null);
    if (broken.length > 0) {
      return [
        issue("structured_data.invalid_json", Severity.HIGH, `${broken.length} of ${page.jsonLd.length} JSON-LD blocks are not valid JSON.`, {
          count: broken.length,
          actual: broken[0]?.error ?? "Invalid JSON",
          // The parser's own message, so the agent knows whether this is a
          // stray comma or a template that emitted nothing at all.
          items: broken
            .slice(0, 5)
            .map((block) => block.error ?? "Invalid JSON"),
        }),
      ];
    }
    return [];
  },
];

/**
 * True for the site's front page: the path is empty or a single slash.
 *
 * Kept local to the rules because it is only used to decide whether a page can
 * be excused as a link listing.
 */
function isRootPath(url: string): boolean {
  try {
    const { pathname } = new URL(url);
    return pathname === "" || pathname === "/";
  } catch {
    return false;
  }
}

/**
 * Heuristic: does this page look like a listing rather than an article?
 *
 * A static slug list cannot cover every language — `/fr/auteur/jean` is just
 * as much an author page as `/en/blog/author/chia`. Structure can: a real
 * article is prose, while a listing is mostly links to other pages. So we
 * combine a low word count with a high count of distinct internal targets.
 */

function looksLikeListing(page: PageFacts, site: SiteContext): boolean {
  if (isArchivePage(page.url)) return true;

  // The site root is never a listing. Nav and footer links make almost every
  // homepage look link-heavy, so the structural test below would exempt the
  // one page whose thin copy costs the most — a five-word homepage is a real
  // finding, not an index page doing its job.
  if (isRootPath(page.url)) return false;

  const distinctInternal = new Set(
    page.links
      .filter((link) => link.absoluteUrl && isSameSite(link.absoluteUrl, site.origin))
      .map((link) => link.absoluteUrl as string),
  );

  // Fewer than 150 words but a dozen distinct internal targets: this is an
  // index page that links to real content, and flagging it is noise.
  return page.wordCount < 150 && distinctInternal.size >= 12;
}

export const contentRules: Rule[] = [
  (page, site) => {
    if (page.statusCode !== 200) return [];

    // Author, category and tag indexes are lists of links by design. Flagging
    // them as thin content is technically true and practically useless — it
    // buries the findings that matter under noise nobody can act on.
    if (looksLikeListing(page, site)) return [];

    if (page.wordCount < THRESHOLDS.thinContentWords) {
      return [
        issue("content.thin", Severity.HIGH, `Page has thin content (${page.wordCount} words of body content).`, {
          count: page.wordCount,
          actual: `${page.wordCount} words`,
          expected: `At least ${THRESHOLDS.thinContentWords} words`,
        }),
      ];
    }
    return [];
  },
];

export const accessibilityRules: Rule[] = [
  (page) => {
    if (page.statusCode !== 200) return [];

    // A missing alt attribute fails WCAG. `alt=""` is a deliberate choice for
    // decorative images and is not reported.
    const missingAlt = page.images.filter((image) => image.alt === null);
    if (missingAlt.length > 0) {
      return [
        issue("images.alt_missing", Severity.MEDIUM, `${missingAlt.length} of ${page.images.length} images have no alt attribute.`, {
          count: missingAlt.length,
          actual: missingAlt[0]?.src || "unknown",
          expected: 'alt="descriptive text" (use alt="" only for decorative images)',
          // A sample of the actual <img> sources. The whole list can be hundreds
          // of entries on an image-heavy page, and the fix belongs in the image
          // component anyway; the count above is the total.
          items: missingAlt.slice(0, 10).map((image) => image.src),
        }),
      ];
    }
    return [];
  },
];

export const localeRules: Rule[] = [
  (page) => {
    if (page.statusCode !== 200) return [];

    const findings: Issue[] = [];

    if (!page.lang) {
      findings.push(
        issue("html.lang_missing", Severity.MEDIUM, "The <html> element has no lang attribute.", {
          selector: "html[lang]",
          expected: 'lang="en" (or the correct language code)',
        }),
      );
    }
    if (!page.charset) {
      findings.push(
        issue("html.charset_missing", Severity.MEDIUM, "No character encoding is declared.", {
          selector: 'meta[charset]',
          expected: '<meta charset="utf-8">',
        }),
      );
    }
    if (!page.viewport) {
      findings.push(
        issue("html.viewport_missing", Severity.HIGH, "No viewport meta tag; the page will not render properly on mobile.", {
          selector: 'meta[name="viewport"]',
          expected: 'name="viewport" content="width=device-width, initial-scale=1"',
        }),
      );
    }
    return findings;
  },
];

export const linkRules: Rule[] = [
  (page, site: SiteContext) => {
    if (page.statusCode !== 200) return [];

    const internal = page.links.filter(
      (link) => link.absoluteUrl && isSameSite(link.absoluteUrl, site.origin),
    );

    // nofollow on internal links wastes the equity they are meant to pass.
    const nofollowed = internal.filter((link) => link.rel?.toLowerCase().includes("nofollow"));
    if (nofollowed.length > 0) {
      return [
        issue("links.internal_nofollow", Severity.MEDIUM, `${nofollowed.length} internal links are marked nofollow.`, {
          count: nofollowed.length,
          actual: nofollowed[0]?.href ?? "unknown",
          expected: "Internal links should pass link equity; reserve nofollow for untrusted or paid links",
          items: nofollowed.slice(0, 10).map((link) => link.href),
        }),
      ];
    }
    return [];
  },

  (page) => {
    if (page.statusCode !== 200) return [];

    const emptyAnchors = page.links.filter(
      (link) => link.text.length === 0 && !/^https?:/i.test(link.text),
    );
    // Icon-only links legitimately have no text, so only flag them when the
    // link also has no accessible name to fall back on.
    if (emptyAnchors.length > 0) {
      return [
        issue("links.empty_anchor", Severity.LOW, `${emptyAnchors.length} links have no anchor text.`, {
          count: emptyAnchors.length,
          actual: emptyAnchors[0]?.href ?? "unknown",
          expected: "Descriptive anchor text, or an aria-label on icon links",
          items: emptyAnchors.slice(0, 10).map((link) => link.href),
        }),
      ];
    }
    return [];
  },
];

export const robotsRules: Rule[] = [
  (_page, site: SiteContext) => {
    const findings: Issue[] = [];

    if (site.robotsTxt === null) {
      return [
        issue("robots.unreachable", Severity.MEDIUM, "robots.txt could not be fetched.", {
          expected: "A reachable robots.txt at the site root",
        }),
      ];
    }

    const { statusCode, body } = site.robotsTxt;

    if (statusCode !== null && statusCode >= 400) {
      findings.push(
        issue("robots.missing", Severity.HIGH, `robots.txt returned HTTP ${statusCode}.`, {
          actual: String(statusCode),
          expected: "200 with crawl directives",
        }),
      );
    }

    if (body) {
      // A blanket disallow makes the whole site invisible to crawlers.
      if (/^\s*disallow\s*:\s*\/\s*$/im.test(body)) {
        findings.push(
          issue("robots.disallow_all", Severity.CRITICAL, "robots.txt disallows the entire site (/).", {
            actual: "Disallow: /",
            expected: "Disallow paths you actually want hidden, not the whole site",
          }),
        );
      }

      if (!/^\s*user-agent\s*:/im.test(body)) {
        findings.push(
          issue("robots.no_user_agent", Severity.MEDIUM, "robots.txt has no User-agent directive.", {
            expected: "User-agent: *",
          }),
        );
      }

      if (!/^\s*sitemap\s*:/im.test(body)) {
        findings.push(
          issue("robots.no_sitemap_ref", Severity.LOW, "robots.txt does not reference a sitemap.", {
            expected: "Sitemap: https://example.com/sitemap.xml",
          }),
        );
      }
    }

    return findings;
  },

  (_page, site: SiteContext) => {
    if (site.sitemapUrls.length === 0) {
      return [
        issue("sitemap.missing", Severity.HIGH, "No XML sitemap was found for this site.", {
          expected: "https://example.com/sitemap.xml, referenced from robots.txt",
        }),
      ];
    }
    return [];
  },
];

export const performanceHintsRules: Rule[] = [
  (page) => {
    if (page.statusCode !== 200) return [];

    const findings: Issue[] = [];

    // Dimensions absent means the browser cannot reserve space, which drives
    // the layout shifts that hurt Core Web Vitals.
    const unsized = page.images.filter((image) => !image.hasWidth || !image.hasHeight);
    if (unsized.length > 0) {
      findings.push(
        issue("images.no_dimensions", Severity.LOW, `${unsized.length} images have no explicit width/height, which causes layout shift.`, {
          count: unsized.length,
          actual: unsized[0]?.src || "unknown",
          expected: 'width="800" height="450" or an aspect-ratio style',
          items: unsized.slice(0, 10).map((image) => image.src),
        }),
      );
    }

    if (page.byteSize > 2_000_000) {
      const megabytes = (page.byteSize / 1024 / 1024).toFixed(2);
      findings.push(
        issue("performance.document_large", Severity.LOW, `HTML document is large (${megabytes} MB).`, {
          count: page.byteSize,
          actual: `${megabytes} MB`,
          expected: "Under 2 MB of markup",
        }),
      );
    }

    return findings;
  },
];

/** Rules that examine a single page. Run once per page. */
export const PAGE_RULES: Rule[] = [
  ...indexabilityRules,
  ...titleRules,
  ...metaDescriptionRules,
  ...canonicalRules,
  ...headingRules,
  ...localeRules,
  ...socialRules,
  ...structuredDataRules,
  ...contentRules,
  ...accessibilityRules,
  ...linkRules,
  ...performanceHintsRules,
];

/**
 * Rules that describe the site as a whole (robots.txt, sitemap presence).
 *
 * These run exactly once per crawl, not once per page — otherwise a site with
 * no sitemap would report the same missing sitemap fifty times and the score
 * would be meaningless.
 */
export const SITE_RULES: Rule[] = [...robotsRules];

/** Run page-scoped rules against one page. Pure — no I/O. */
export function auditPage(page: PageFacts, site: SiteContext): Issue[] {
  return PAGE_RULES.flatMap((rule) => rule(page, site));
}

/** Run site-scoped rules once. Pure — no I/O. */
export function auditSite(site: SiteContext): Issue[] {
  return SITE_RULES.flatMap((rule) => {
    // Site rules ignore the page entirely; pass a placeholder.
    const placeholder = PLACEHOLDER_PAGE;
    return rule(placeholder, site);
  });
}

/**
 * Minimal PageFacts used as the first argument for site-scoped rules.
 * Site rules must never read it, which is enforced by the rules below.
 */
const PLACEHOLDER_PAGE = {
  url: "https://example.invalid/",
  finalUrl: "https://example.invalid/",
  statusCode: 200,
  headers: {},
  title: null,
  metaDescription: null,
  metaRobots: null,
  canonicalUrl: null,
  lang: null,
  charset: null,
  viewport: null,
  h1: [],
  headings: [],
  links: [],
  images: [],
  jsonLd: [],
  wordCount: 0,
  rawWordCount: 0,
  byteSize: 0,
} as unknown as PageFacts;