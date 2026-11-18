import { describe, it, expect } from "vitest";
import {
  normalizeUrl,
  toOrigin,
  isSameSite,
  isLikelyNonContentPath,
  isArchivePage,
  stripLocalePrefix,
} from "@/lib/audit/url";
import { extractPageFacts } from "@/lib/audit/extract";
import { auditPage, auditSite } from "@/lib/audit/rules";
import { calculateScore } from "@/lib/audit/scoring";
import { isAllowedByRobots } from "@/lib/audit/crawler";
import { isBlockedHostname } from "@/lib/audit/input";
import { SiteContextSchema, type Severity } from "@/lib/audit/types";

const BASE = "https://techiadigital.com";

const emptySite = SiteContextSchema.parse({
  origin: BASE,
  robotsTxt: { statusCode: 200, body: "User-agent: *\nAllow: /\n" },
  sitemapUrls: [`${BASE}/sitemap.xml`],
});

function facts(html: string, overrides: Partial<Parameters<typeof extractPageFacts>[0]> = {}) {
  return extractPageFacts({
    url: BASE,
    finalUrl: BASE,
    statusCode: 200,
    html,
    headers: { "content-type": "text/html; charset=utf-8" },
    ...overrides,
  });
}

/** Rule codes present in a page's findings. */
function ruleCodes(html: string): string[] {
  return auditPage(facts(html), emptySite).map((issue) => issue.ruleCode);
}

describe("normalizeUrl", () => {
  it("collapses http/https, www, trailing slash and case", () => {
    expect(normalizeUrl("http://www.TechiaDigital.com/")).toBe(BASE);
    expect(normalizeUrl("https://techiadigital.com")).toBe(BASE);
    expect(normalizeUrl("https://techiadigital.com/")).toBe(BASE);
  });

  it("strips the fragment but keeps meaningful query params", () => {
    expect(normalizeUrl(`${BASE}/about#team`)).toBe(`${BASE}/about`);
    expect(normalizeUrl(`${BASE}/post?id=7`)).toBe(`${BASE}/post?id=7`);
  });

  it("drops tracking params but preserves real ones", () => {
    expect(normalizeUrl(`${BASE}/x?utm_source=a&id=3&fbclid=z`)).toBe(`${BASE}/x?id=3`);
  });

  it("sorts query params so order does not create false duplicates", () => {
    expect(normalizeUrl(`${BASE}/p?b=2&a=1`)).toBe(`${BASE}/p?a=1&b=2`);
  });

  it("collapses duplicate path slashes", () => {
    expect(normalizeUrl(`${BASE}//services//web`)).toBe(`${BASE}/services/web`);
  });

  it("rejects non-navigational schemes", () => {
    for (const input of ["mailto:a@b.com", "tel:+123", "javascript:void(0)", "#top"]) {
      expect(normalizeUrl(input)).toBeNull();
    }
  });
});

describe("toOrigin and isSameSite", () => {
  it("treats www and apex as one site", () => {
    expect(toOrigin("https://www.techiadigital.com/x")).toBe(BASE);
    expect(isSameSite("https://www.techiadigital.com/a", BASE)).toBe(true);
  });

  it("does not treat a subdomain as the same site", () => {
    expect(isSameSite("https://blog.techiadigital.com/a", BASE)).toBe(false);
  });
});

describe("isLikelyNonContentPath", () => {
  it("skips archives, search and commerce paths", () => {
    for (const path of ["/tag/web", "/2024/05/post", "/search", "/wp-admin/x", "/cart"]) {
      expect(isLikelyNonContentPath(path)).toBe(true);
    }
  });

  it("keeps real content paths", () => {
    for (const path of ["/", "/about", "/services/web-design", "/blog/how-to-seo"]) {
      expect(isLikelyNonContentPath(path)).toBe(false);
    }
  });

  it("matches archives behind a locale prefix", () => {
    // These are exactly the shapes on techiadigital.com, and the anchored
    // patterns missed them until the locale prefix was stripped.
    for (const path of [
      "/en/blog/category/web-growth-solutions",
      "/en/blog/author/chia",
      "/fr/category/marketing",
      "/en-gb/tag/seo",
    ]) {
      expect(isLikelyNonContentPath(path)).toBe(true);
    }
  });

  it("does not mistake a longer word for a locale", () => {
    expect(isLikelyNonContentPath("/enquiries/contact")).toBe(false);
    expect(stripLocalePrefix("/enquiries")).toBe("/enquiries");
    expect(stripLocalePrefix("/en/about")).toBe("/about");
    expect(stripLocalePrefix("/about")).toBe("/about");
  });
});

describe("isArchivePage", () => {
  it("identifies listing pages by their slug", () => {
    for (const url of [
      "https://x.com/en/blog/author/chia",
      "https://x.com/category/seo",
      "https://x.com/tag/websites",
      "https://x.com/fr/auteur/jean", // French slug: NOT detected by path
    ]) {
      const expected = !url.includes("auteur");
      expect(isArchivePage(url)).toBe(expected);
    }
  });

  it("does not treat real content pages as archives", () => {
    for (const url of [
      "https://x.com/",
      "https://x.com/en/blog/website-vs-business-management-system",
      "https://x.com/about",
      "https://x.com/services/web-design",
    ]) {
      expect(isArchivePage(url)).toBe(false);
    }
  });
});

describe("listing detection", () => {
  /** A page with little prose but many outbound internal links. */
  const listingHtml = (links: number) => `
    <html><body><h1>Articles</h1><p>short intro</p>
      ${Array.from(
        { length: links },
        (_, i) => `<a href="/en/blog/post-${i}">Post ${i}</a>`,
      ).join("")}
    </body></html>`;

  it("stands down on a link-heavy index page, whatever language", () => {
    // French slug, so only the structural signal can save us here.
    const codes = auditPage(
      facts(listingHtml(15), {
        url: `${BASE}/fr/auteur/jean`,
        finalUrl: `${BASE}/fr/auteur/jean`,
      }),
      emptySite,
    ).map((issue) => issue.ruleCode);

    expect(codes).not.toContain("content.thin");
  });

  it("still flags a genuinely thin article that links out little", () => {
    const codes = auditPage(
      facts(listingHtml(2), {
        url: `${BASE}/en/blog/an-article`,
        finalUrl: `${BASE}/en/blog/an-article`,
      }),
      emptySite,
    ).map((issue) => issue.ruleCode);

    expect(codes).toContain("content.thin");
  });

  it("still flags a link-heavy front page as thin", () => {
    const codes = auditPage(
      facts(listingHtml(15), {
        url: `${BASE}/`,
        finalUrl: `${BASE}/`,
      }),
      emptySite,
    ).map((issue) => issue.ruleCode);

    expect(codes).toContain("content.thin");
  });
});

describe("archive pages", () => {
  it("does not report a short category listing as thin content", () => {
    const codes = auditPage(
      facts(`<html><body><h1>Category</h1><p>short</p></body></html>`, {
        url: `${BASE}/en/blog/category/seo`,
        finalUrl: `${BASE}/en/blog/category/seo`,
      }),
      emptySite,
    ).map((issue) => issue.ruleCode);

    expect(codes).not.toContain("content.thin");
  });

  it("still reports thin content on a real article", () => {
    const codes = auditPage(
      facts(`<html><body><h1>Article</h1><p>short</p></body></html>`, {
        url: `${BASE}/en/blog/an-article`,
        finalUrl: `${BASE}/en/blog/an-article`,
      }),
      emptySite,
    ).map((issue) => issue.ruleCode);

    expect(codes).toContain("content.thin");
  });
});

describe("extractPageFacts", () => {
  it("pulls head metadata, headings, links and images", () => {
    const page = facts(`
      <html lang="en">
        <head>
          <meta charset="utf-8">
          <title>Web Design and SEO Services</title>
          <meta name="description" content="Techiadigital builds fast websites and helps them rank on Google.">
          <link rel="canonical" href="${BASE}/">
          <meta property="og:title" content="Techiadigital">
          <meta property="og:image" content="${BASE}/og.png">
          <script type="application/ld+json">{"@type":"Organization","name":"Techiadigital"}</script>
        </head>
        <body>
          <h1>Web design that ranks</h1>
          <h2>Our services</h2>
          <img src="/a.png" alt="A dashboard" width="800" height="450">
          <a href="/about">About us</a>
          <a href="mailto:hi@techiadigital.com">Email</a>
        </body>
      </html>
    `);

    expect(page.title).toBe("Web Design and SEO Services");
    expect(page.lang).toBe("en");
    expect(page.charset).toBe("utf-8");
    expect(page.h1).toEqual(["Web design that ranks"]);
    expect(page.headings.map((h) => h.level)).toEqual([1, 2]);
    expect(page.openGraph?.image).toBe(`${BASE}/og.png`);
    expect(page.jsonLd[0]?.type).toBe("Organization");
    expect(page.jsonLd[0]?.error).toBeNull();

    // mailto must not become a crawlable link
    const hrefs = page.links.map((link) => link.absoluteUrl);
    expect(hrefs).toContain(`${BASE}/about`);
    expect(hrefs.some((href) => href?.startsWith("mailto:"))).toBe(false);
  });

  it("reports malformed JSON-LD rather than dropping it", () => {
    const page = facts(
      `<html><head><script type="application/ld+json">{ not: valid }</script></head><body></body></html>`,
    );
    expect(page.jsonLd[0]?.error).not.toBeNull();
  });

  it("prefers the content container when counting words", () => {
    // 80 words of article ("real content" x40), 200 words of nav chrome.
    // Counting raw text would report 280 and make a thin page look substantial.
    const withArticle = facts(
      `<html><body><main><article>${"real content ".repeat(40)}</article></main>
       <nav>${"menu item ".repeat(200)}</nav></body></html>`,
    );
    expect(withArticle.wordCount).toBeLessThan(withArticle.rawWordCount);
    expect(withArticle.wordCount).toBe(80);
  });

  it("treats a missing alt as an issue but ignores a deliberate alt=\"\"", () => {
    expect(ruleCodes(`<html><body><h1>x</h1><img src="a.png"></body></html>`)).toContain(
      "images.alt_missing",
    );
    expect(
      ruleCodes(`<html><body><h1>x</h1><img src="a.png" alt=""></body></html>`),
    ).not.toContain("images.alt_missing");
  });
});

describe("auditPage rules", () => {
  it("flags a missing title as critical", () => {
    const found = auditPage(facts("<html><body><h1>x</h1></body></html>"), emptySite);
    const titleIssue = found.find((issue) => issue.ruleCode === "meta.title.missing");
    expect(titleIssue?.severity).toBe("CRITICAL");
  });

  it("flags title length at both ends", () => {
    expect(ruleCodes(`<html><head><title>Short</title></head><body></body></html>`)).toContain(
      "meta.title.too_short",
    );
    expect(
      ruleCodes(`<html><head><title>${"a".repeat(90)}</title></head><body></body></html>`),
    ).toContain("meta.title.too_long");
  });

  it("treats a cross-domain canonical as critical", () => {
    const found = auditPage(
      facts(
        `<html><head><link rel="canonical" href="https://other.com/x"></head><body></body></html>`,
      ),
      emptySite,
    );
    expect(
      found.find((issue) => issue.ruleCode === "canonical.mismatch")?.severity,
    ).toBe("CRITICAL");
  });

  it("accepts a correct self-referencing canonical", () => {
    expect(ruleCodes(`<html><head><link rel="canonical" href="${BASE}/"></head><body></body></html>`))
      .not.toContain("canonical.mismatch");
  });

  it("flags noindex from both the meta tag and the response header", () => {
    expect(
      ruleCodes(`<html><head><meta name="robots" content="noindex, follow"></head><body></body></html>`),
    ).toContain("indexability.meta_noindex");

    const viaHeader = auditPage(
      facts("<html><body></body></html>", { headers: { "x-robots-tag": "noindex" } }),
      emptySite,
    );
    expect(viaHeader.map((issue) => issue.ruleCode)).toContain("indexability.x_robots_noindex");
  });

  it("flags a relative og:image, which cannot render when shared", () => {
    expect(
      ruleCodes(`<html><head><meta property="og:image" content="/og.png"></head><body></body></html>`),
    ).toContain("social.og.image_relative");
  });

  it("flags thin content and missing structured data", () => {
    const codes = ruleCodes(`<html><body><h1>x</h1><p>short</p></body></html>`);
    expect(codes).toContain("content.thin");
    expect(codes).toContain("structured_data.missing");
  });

  it("flags skipped heading levels", () => {
    expect(
      ruleCodes(`<html><body><h1>a</h1><h4>b</h4></body></html>`),
    ).toContain("heading.level.skipped");
  });

  it("flags missing viewport as high severity", () => {
    const found = auditPage(facts("<html><body></body></html>"), emptySite);
    expect(found.find((issue) => issue.ruleCode === "html.viewport_missing")?.severity).toBe("HIGH");
  });

  it("does not run page rules on an error page", () => {
    const found = auditPage(
      facts("<html><body>Not found</body></html>", { statusCode: 404 }),
      emptySite,
    );
    expect(found.map((issue) => issue.ruleCode)).toContain("http.error");
    expect(found.map((issue) => issue.ruleCode)).not.toContain("meta.title.missing");
  });
});

describe("auditSite rules", () => {
  it("reports a missing sitemap exactly once, not per page", () => {
    const site = SiteContextSchema.parse({
      origin: BASE,
      robotsTxt: { statusCode: 200, body: "User-agent: *\nAllow: /\n" },
      sitemapUrls: [],
    });
    const found = auditSite(site);
    const sitemapIssues = found.filter((issue) => issue.ruleCode === "sitemap.missing");
    // The point of site-scoped rules: one report, not one per crawled page.
    expect(sitemapIssues).toHaveLength(1);
  });

  it("flags a sitewide disallow as critical", () => {
    const site = SiteContextSchema.parse({
      origin: BASE,
      robotsTxt: { statusCode: 200, body: "User-agent: *\nDisallow: /\n" },
      sitemapUrls: [`${BASE}/sitemap.xml`],
    });
    const found = auditSite(site);
    expect(found.find((issue) => issue.ruleCode === "robots.disallow_all")?.severity).toBe(
      "CRITICAL",
    );
  });
});

describe("calculateScore", () => {
  const issue = (severity: Severity, ruleCode = "x.y") => ({
    ruleCode,
    severity,
    message: "m",
  });

  it("returns 100 when there is nothing to report", () => {
    expect(calculateScore([], 10).score).toBe(100);
  });

  it("drops as severity rises", () => {
    const low = calculateScore([issue("LOW")], 1).score;
    const medium = calculateScore([issue("MEDIUM")], 1).score;
    const critical = calculateScore([issue("CRITICAL")], 1).score;
    expect(low).toBeGreaterThan(medium);
    expect(medium).toBeGreaterThan(critical);
  });

  it("penalises a repeated rule less than the raw count suggests", () => {
    // 25 identical low-severity issues should not be 25x a single one.
    const many = Array.from({ length: 25 }, () => issue("LOW"));
    const single = calculateScore([issue("LOW")], 25).score;
    const repeated = calculateScore(many, 25).score;
    expect(repeated).toBeLessThan(single);
    expect(repeated).toBeGreaterThan(single - 40);
  });

  it("stays within 0-100 under extreme input", () => {
    const flood = Array.from({ length: 500 }, (_, index) =>
      issue("CRITICAL", `rule.${index % 50}`),
    );
    const { score } = calculateScore(flood, 500);
    expect(score).toBeGreaterThanOrEqual(0);
    expect(score).toBeLessThanOrEqual(100);
  });

  it("counts by severity and by rule", () => {
    const { countsBySeverity, countsByRule } = calculateScore(
      [issue("HIGH", "a.b"), issue("HIGH", "a.b"), issue("LOW", "c.d")],
      2,
    );
    expect(countsBySeverity.HIGH).toBe(2);
    expect(countsBySeverity.LOW).toBe(1);
    expect(countsByRule["a.b"]).toBe(2);
  });
});

describe("isAllowedByRobots", () => {
  it("allows everything when there is no robots.txt", () => {
    expect(isAllowedByRobots(null, "/admin")).toBe(true);
  });

  it("honours a wildcard disallow", () => {
    const robots = "User-agent: *\nDisallow: /admin\nDisallow: /private\n";
    expect(isAllowedByRobots(robots, "/admin/panel")).toBe(false);
    expect(isAllowedByRobots(robots, "/about")).toBe(true);
  });

  it("prefers a more specific user-agent group", () => {
    const robots = "User-agent: *\nDisallow: /\n\nUser-agent: OC-SEO-Audit\nDisallow: /secret\n";
    expect(isAllowedByRobots(robots, "/about")).toBe(true);
    expect(isAllowedByRobots(robots, "/secret")).toBe(false);
  });

  it("lets a longer Allow rule win over a shorter Disallow", () => {
    const robots = "User-agent: *\nDisallow: /blog\nAllow: /blog/public\n";
    expect(isAllowedByRobots(robots, "/blog/public/post")).toBe(true);
    expect(isAllowedByRobots(robots, "/blog/private")).toBe(false);
  });

  it("handles an empty Disallow, which means allow all", () => {
    expect(isAllowedByRobots("User-agent: *\nDisallow:\n", "/anything")).toBe(true);
  });
});

describe("isBlockedHostname", () => {
  it("blocks loopback and private ranges", () => {
    for (const host of [
      "localhost",
      "127.0.0.1",
      "10.1.2.3",
      "172.16.0.1",
      "192.168.1.1",
      "169.254.169.254", // cloud metadata
      "::1",
      "0.0.0.0",
    ]) {
      expect(isBlockedHostname(host)).toBe(true);
    }
  });

  it("allows ordinary public hosts", () => {
    for (const host of ["techiadigital.com", "8.8.8.8", "172.32.0.1", "www.google.com"]) {
      expect(isBlockedHostname(host)).toBe(false);
    }
  });
});

describe("AuditRequestSchema domain input", () => {
  // The website fields ask for a bare domain; the schema is the one place that
  // turns it into the https URL the crawler needs, so the API, the free scan and
  // the competitor comparison all get the same normalisation.
  it("adds https:// to a bare domain", async () => {
    const { AuditRequestSchema } = await import("@/lib/audit/input");
    const parsed = AuditRequestSchema.safeParse({ url: "  example.com  " });
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.url).toBe("https://example.com");
  });

  it("keeps a path on a bare domain", async () => {
    const { AuditRequestSchema } = await import("@/lib/audit/input");
    const parsed = AuditRequestSchema.safeParse({ url: "example.com/blog" });
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.url).toBe("https://example.com/blog");
  });

  it("refuses plain http rather than silently upgrading it", async () => {
    const { AuditRequestSchema } = await import("@/lib/audit/input");
    const parsed = AuditRequestSchema.safeParse({ url: "http://example.com" });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues[0]?.message).toMatch(/secure/i);
    }
  });

  it("refuses non-web schemes", async () => {
    const { AuditRequestSchema } = await import("@/lib/audit/input");
    for (const url of ["ftp://example.com", "javascript://example.com"]) {
      expect(AuditRequestSchema.safeParse({ url }).success).toBe(false);
    }
  });

  it("defaults to a page budget that clears the templates", async () => {
    const { AuditRequestSchema, DEFAULT_AUDIT_PAGE_LIMIT } = await import(
      "@/lib/audit/input"
    );
    const parsed = AuditRequestSchema.safeParse({ url: "example.com" });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.maxPages).toBe(DEFAULT_AUDIT_PAGE_LIMIT);
      expect(parsed.data.maxPages).toBeGreaterThanOrEqual(50);
    }
  });

  it("keeps an explicit page budget", async () => {
    const { AuditRequestSchema } = await import("@/lib/audit/input");
    const parsed = AuditRequestSchema.safeParse({ url: "example.com", maxPages: 100 });
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.maxPages).toBe(100);
  });
});

describe("AuditRequestSchema transport gates", () => {
  // Ports and credentials are enforced at the schema as well as in
  // safe-fetch: the schema is what the routes and the competitor form share,
  // so a bypass has to clear both. Full resolution checks live in
  // src/lib/net/__tests__/safe-fetch.test.ts.
  it("rejects embedded credentials", async () => {
    const { AuditRequestSchema } = await import("@/lib/audit/input");
    expect(
      AuditRequestSchema.safeParse({ url: "https://user:pass@example.com/" }).success,
    ).toBe(false);
  });

  it("rejects non-standard ports", async () => {
    const { AuditRequestSchema } = await import("@/lib/audit/input");
    expect(
      AuditRequestSchema.safeParse({ url: "https://example.com:8080/" }).success,
    ).toBe(false);
    expect(
      AuditRequestSchema.safeParse({ url: "https://example.com/" }).success,
    ).toBe(true);
  });
});