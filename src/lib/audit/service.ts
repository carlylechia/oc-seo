import { prisma } from "@/lib/db";
import { crawlAndAudit } from "@/lib/audit/crawler";
import { toOrigin } from "@/lib/audit/url";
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
export async function runAndSaveAudit(request: AuditRequest): Promise<{
  crawlRunId: string;
  siteId: string;
  origin: string;
}> {
  const origin = toOrigin(request.url);
  if (!origin) throw new Error(`Cannot derive origin from ${request.url}`);

  // Upsert first so we have a siteId before crawling, and so a crawl always
  // has a parent even if the crawl itself fails.
  const site = await prisma.site.upsert({
    where: { origin },
    create: { origin, name: new URL(origin).hostname },
    update: {},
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