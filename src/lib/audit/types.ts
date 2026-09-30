import { z } from "zod";

/** Severity of a single finding. Ordinal order matters — we sort by it. */
export const Severity = {
  CRITICAL: "CRITICAL",
  HIGH: "HIGH",
  MEDIUM: "MEDIUM",
  LOW: "LOW",
  INFO: "INFO",
} as const;

export type Severity = (typeof Severity)[keyof typeof Severity];

export const SeveritySchema = z.enum([
  "CRITICAL",
  "HIGH",
  "MEDIUM",
  "LOW",
  "INFO",
]);

/** Highest-first. Used for sorting and for "worst severity" rollups. */
export const SEVERITY_ORDER: readonly Severity[] = [
  "CRITICAL",
  "HIGH",
  "MEDIUM",
  "LOW",
  "INFO",
];

/** Weights used to turn findings into a single 0-100 health score. */
export const SEVERITY_WEIGHT: Record<Severity, number> = {
  CRITICAL: 10,
  HIGH: 5,
  MEDIUM: 2,
  LOW: 1,
  INFO: 0,
};

/**
 * A finding produced by a rule. `detail` is page-specific evidence and is
 * stored as JSONB, so keep it small and serialisable.
 */
export const IssueSchema = z.object({
  ruleCode: z.string().min(1),
  severity: SeveritySchema,
  message: z.string().min(1),
  detail: z
    .object({
      /** The value we actually found */
      actual: z.string().optional(),
      /** What it should be */
      expected: z.string().optional(),
      /** Which element or field triggered it */
      selector: z.string().optional(),
      /** Free-form numeric context, e.g. counts */
      count: z.number().int().nonnegative().optional(),
    })
    .passthrough()
    .nullable()
    .optional(),
  /** Set when the issue is about something other than the page itself */
  relatedUrl: z.string().url().optional(),
  /**
   * The page this finding came from. Attached by the crawler, not by rules,
   * so that a site-wide finding (robots.txt, missing sitemap) can be attributed
   * to the crawl while still being deduplicated in the report.
   */
  pageUrl: z.string().url().optional(),
});

export type Issue = z.infer<typeof IssueSchema>;

export const IssueArraySchema = z.array(IssueSchema);

/**
 * Facts extracted from a fetched HTML document. This is the single input
 * every on-page rule reads from, so rules stay pure and trivially testable.
 */
export const PageFactsSchema = z.object({
  url: z.string().url(),
  finalUrl: z.string().url(),
  statusCode: z.number().int(),
  contentType: z.string().optional(),

  /** Response headers we care about. Lower-cased keys. */
  headers: z.record(z.string(), z.string()),

  title: z.string().nullable(),
  metaDescription: z.string().nullable(),
  /** Raw robots meta content, e.g. "noindex, follow" */
  metaRobots: z.string().nullable(),
  canonicalUrl: z.string().nullable(),
  lang: z.string().nullable(),
  charset: z.string().nullable(),
  viewport: z.string().nullable(),

  /** Open Graph / Twitter card. Drives social sharing previews. */
  openGraph: z
    .object({
      title: z.string().nullable(),
      description: z.string().nullable(),
      image: z.string().nullable(),
      url: z.string().nullable(),
      type: z.string().nullable(),
      siteName: z.string().nullable(),
    })
    .optional(),
  twitterCard: z.string().nullable(),

  h1: z.array(z.string()),
  headings: z.array(
    z.object({
      level: z.number().int().min(1).max(6),
      text: z.string(),
    })
  ),

  /** Anchors found in the document body. */
  links: z.array(
    z.object({
      href: z.string(),
      /** Resolved absolute URL */
      absoluteUrl: z.string().nullable(),
      rel: z.string().nullable(),
      text: z.string(),
    })
  ),

  images: z.array(
    z.object({
      src: z.string(),
      alt: z.string().nullable(),
      hasWidth: z.boolean(),
      hasHeight: z.boolean(),
      loading: z.string().nullable(),
    })
  ),

  /** JSON-LD blocks. `raw` kept verbatim so we can report parse failures. */
  jsonLd: z.array(
    z.object({
      raw: z.string(),
      /** null when JSON.parse or the shape check failed */
      error: z.string().nullable(),
      /** The @type of the top-level object, when extractable */
      type: z.string().nullable(),
    })
  ),

  /** Word count of visible main text, after removing script/style/nav/footer. */
  wordCount: z.number().int().nonnegative(),

  /** Word count before removing boilerplate, to spot thin pages. */
  rawWordCount: z.number().int().nonnegative(),

  byteSize: z.number().int().nonnegative(),
});

export type PageFacts = z.infer<typeof PageFactsSchema>;

/** Result of a rule run against one page. */
export const PageAuditSchema = z.object({
  url: z.string().url(),
  issues: IssueArraySchema,
});

export type PageAudit = z.infer<typeof PageAuditSchema>;

/** Site-wide inputs a rule may need beyond a single page. */
export const SiteContextSchema = z.object({
  origin: z.string().url(),
  robotsTxt: z
    .object({
      /** null when the fetch failed entirely */
      statusCode: z.number().int().nullable(),
      body: z.string().nullable(),
    })
    .nullable(),
  sitemapUrls: z.array(z.string().url()),
});

export type SiteContext = z.infer<typeof SiteContextSchema>;

/** Rules operate on this and return findings. Kept pure and sync. */
export type Rule = (page: PageFacts, site: SiteContext) => Issue[];

/** Full result of auditing a site. */
export const AuditReportSchema = z.object({
  origin: z.string().url(),
  pages: z.array(PageAuditSchema),
  issues: IssueArraySchema,
  score: z.number().int().min(0).max(100),
  countsBySeverity: z.record(SeveritySchema, z.number().int().nonnegative()),
  countsByRule: z.record(z.string(), z.number().int().nonnegative()),
  pagesCrawled: z.number().int().nonnegative(),
  pagesFailed: z.number().int().nonnegative(),
});

export type AuditReport = z.infer<typeof AuditReportSchema>;