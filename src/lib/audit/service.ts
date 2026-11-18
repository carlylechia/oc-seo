import { prisma } from "@/lib/db";
import { crawlAndAudit } from "@/lib/audit/crawler";
import { toOrigin } from "@/lib/audit/url";
import { resolveSiteForScan } from "@/lib/site/resolve";
import type { AuditRequest } from "@/lib/audit/input";
import type { Issue, PageFacts } from "@/lib/audit/types";
import { Prisma } from "@/generated/prisma";

/**
 * Run a crawl and persist it as an immutable snapshot.
 *
 * Persisting per-page and per-issue rows (rather than a JSON blob) is what
 * lets us diff a crawl against the previous one later, which is the feature
 * clients actually pay for: "what did you fix, and did it help?"
 */
/**
 * @param ownerId The account the audit belongs to, or `null` for an anonymous
 *   free scan. Taken as a separate argument rather than added to
 *   `AuditRequest`, because `AuditRequest` is parsed from the request body — an
 *   `ownerId` in there would be attacker-controlled and would let anyone write
 *   an audit into someone else's account.
 */
export async function runAndSaveAudit(
  request: AuditRequest,
  ownerId: string | null,
): Promise<{
  crawlRunId: string;
  siteId: string;
  origin: string;
}> {
  const origin = toOrigin(request.url);
  if (!origin) throw new Error(`Cannot derive origin from ${request.url}`);

  // Resolve first so we have a siteId before crawling, and so a crawl always
  // has a parent even if the crawl itself fails. Scoped to the owner, so two
  // accounts auditing the same domain each get their own row.
  const site = await resolveSiteForScan(origin, ownerId);

  // Remember the budget. Doing it before the crawl means a run that fails
  // halfway still leaves the chosen page count in place for the next attempt,
  // which is what someone retrying actually wants.
  await prisma.site.update({
    where: { id: site.id },
    data: { pageLimit: request.maxPages },
  });

  const crawlRun = await prisma.crawlRun.create({
    data: { siteId: site.id, status: "RUNNING", startedAt: new Date() },
  });

  try {
    const report = await crawlAndAudit(request.url, {
      maxPages: request.maxPages,
    });

    await persistReport(crawlRun.id, report.pageFacts, report.issues, {
      score: report.score,
      pagesCrawled: report.pagesCrawled,
      pagesFailed: report.pagesFailed,
      summary: summarise(report.issues),
    });

    return { crawlRunId: crawlRun.id, siteId: site.id, origin };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown crawl failure";
    await prisma.crawlRun.update({
      where: { id: crawlRun.id },
      data: { status: "FAILED", error: message, finishedAt: new Date() },
    });
    throw error;
  }
}

/**
 * Flatten a page's JSON-LD into a deduplicated list of `@type` values.
 *
 * Only top-level `@type` is read, and only when it is a plain string. JSON-LD
 * permits an array or an object with `@id`, both of which are legitimate but
 * carry less topic signal per token, and pulling nested nodes out of a
 * `@graph` block would add types the page does not present itself as.
 *
 * Normalised to lowercase because `@type` casing varies freely in the wild
 * (`Service`, `service`, `SERVICE`) and it is stored in a scalar list we would
 * otherwise have to compare case-insensitively in application code.
 */
function structuredTypesOf(page: PageFacts): string[] {
  const types = new Set<string>();

  for (const block of page.jsonLd) {
    if (block.error !== null) continue;

    let parsed: unknown;
    try {
      parsed = JSON.parse(block.raw);
    } catch {
      // `error` already covers this, but a block that parsed at extraction time
      // and fails here would mean the two disagree. Skip rather than fail a crawl.
      continue;
    }

    if (!parsed || typeof parsed !== "object") continue;
    const type = (parsed as Record<string, unknown>)["@type"];
    if (typeof type !== "string") continue;

    const cleaned = type.trim().toLowerCase();
    // Anything this long is a URL or an identifier, not a type name.
    if (cleaned.length === 0 || cleaned.length > 40) continue;

    types.add(cleaned);
  }

  return [...types];
}

async function persistReport(
  crawlRunId: string,
  pages: PageFacts[],
  issues: Issue[],
  summaryData: {
    score: number;
    pagesCrawled: number;
    pagesFailed: number;
    summary: string;
  },
): Promise<void> {
  // Map page URL -> created Page row id so issues can reference the right page.
  const pageIdByUrl = new Map<string, string>();

  for (const page of pages) {
    const created = await prisma.page.create({
      data: {
        crawlRunId,
        url: page.url,
        normalizedUrl: page.url,
        statusCode: page.statusCode,
        byteSize: page.byteSize,
        title: page.title,
        metaDescription: page.metaDescription,
        canonicalUrl: page.canonicalUrl,
        lang: page.lang,
        charset: page.charset,
        isIndexable: !(page.metaRobots?.includes("noindex") ?? false),
        wordCount: page.wordCount,
        jsonLdValid:
          page.jsonLd.length > 0 ? page.jsonLd.every((block) => block.error === null) : null,
        // Topic signals for keyword extraction. Persisted rather than re-parsed
        // later, because re-crawling a site to recover its own headings would be
        // absurd.
        headings: page.headings.length > 0 ? page.headings : undefined,
        structuredTypes: structuredTypesOf(page),
      },
    });
    pageIdByUrl.set(page.url, created.id);
  }

  if (issues.length > 0) {
    await prisma.issue.createMany({
      data: issues.map((issue) => ({
        crawlRunId,
        // Site-scoped findings have no pageUrl and stay unattached.
        pageId: issue.pageUrl ? (pageIdByUrl.get(issue.pageUrl) ?? null) : null,
        ruleCode: issue.ruleCode,
        severity: issue.severity,
        message: issue.message,
        detail: (issue.detail ?? undefined) as Prisma.InputJsonValue | undefined,
        relatedUrl: issue.relatedUrl ?? null,
      })),
    });
  }

  await prisma.crawlRun.update({
    where: { id: crawlRunId },
    data: {
      status: "COMPLETE",
      score: summaryData.score,
      pagesCrawled: summaryData.pagesCrawled,
      pagesFailed: summaryData.pagesFailed,
      summary: summaryData.summary,
      finishedAt: new Date(),
    },
  });
}

/**
 * A plain-language rollup of the findings.
 *
 * Deliberately factual rather than persuasive — a tool that tells a client
 * "your site is great, 3 minor issues" is worse than useless.
 */
function summarise(issues: Issue[]): string {
  if (issues.length === 0) return "No issues detected across the crawled pages.";

  const bySeverity = new Map<string, number>();
  for (const issue of issues) {
    bySeverity.set(issue.severity, (bySeverity.get(issue.severity) ?? 0) + 1);
  }

  const order = ["CRITICAL", "HIGH", "MEDIUM", "LOW", "INFO"];
  const parts = order
    .filter((severity) => (bySeverity.get(severity) ?? 0) > 0)
    .map((severity) => `${bySeverity.get(severity)} ${severity.toLowerCase()}`);

  return `${issues.length} issues found: ${parts.join(", ")}.`;
}

/** Load a full report from the database for the results page. */
export async function loadReport(crawlRunId: string) {
  const run = await prisma.crawlRun.findUnique({
    where: { id: crawlRunId },
    include: {
      site: true,
      pages: { orderBy: { url: "asc" } },
      // `page` must be explicitly included, otherwise findings come back
      // without the URL they belong to.
      issues: {
        include: { page: { select: { url: true } } },
        orderBy: [{ severity: "asc" }, { ruleCode: "asc" }],
      },
    },
  });
  return run;
}

/**
 * The rows the LLM brief needs, and nothing else.
 *
 * The workspace asks for this on every render so the "Copy to LLM" button is
 * one click away with a complete export. `loadReport` would work, but it drags
 * in columns the brief never prints (byte sizes, fetch timestamps, site
 * settings) and those travel through the RSC payload for no reason.
 */
export async function loadPromptReport(crawlRunId: string) {
  return prisma.crawlRun.findUnique({
    where: { id: crawlRunId },
    select: {
      id: true,
      startedAt: true,
      score: true,
      summary: true,
      pagesCrawled: true,
      pagesFailed: true,
      site: { select: { origin: true, pageLimit: true } },
      pages: {
        orderBy: { url: "asc" },
        select: {
          url: true,
          statusCode: true,
          title: true,
          metaDescription: true,
          canonicalUrl: true,
          wordCount: true,
          headings: true,
          isIndexable: true,
          inboundInternalLinks: true,
          structuredTypes: true,
          jsonLdValid: true,
        },
      },
      issues: {
        select: {
          ruleCode: true,
          severity: true,
          message: true,
          detail: true,
          relatedUrl: true,
          page: { select: { url: true } },
        },
        orderBy: [{ severity: "asc" }, { ruleCode: "asc" }],
      },
    },
  });
}