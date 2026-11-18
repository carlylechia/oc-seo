import { prisma } from "@/lib/db";
import { getSession, isOperator } from "@/lib/auth/session";
import { findOpportunities, type Opportunity } from "@/lib/intel/opportunities";
import type { Severity } from "@/lib/audit/types";

/**
 * Everything the workspace needs for one site, in a single query set.
 *
 * The audit and the strategy analysis are the same client's report on the same
 * site, so they are loaded together and cross-linked. The valuable insight is
 * the join: a page with a CTR deficit *and* a technical issue is a much better
 * use of an hour than either finding alone.
 */

export interface SiteOverview {
  site: {
    id: string;
    origin: string;
    name: string | null;
    /** Remembered crawl budget for reruns. */
    pageLimit: number;
  };
  latestCrawl: {
    id: string;
    score: number | null;
    status: string;
    summary: string | null;
    pagesCrawled: number;
    createdAt: Date;
  } | null;
  gsc: {
    connected: boolean;
    propertyUrl: string | null;
    accountEmail: string | null;
    lastSyncAt: Date | null;
    lastError: string | null;
    note: string | null;
    /** Consent now lives on the site, not the account. */
    aiConsentGranted: boolean;
    aiConsentAt: Date | null;
    aiConsentBy: string | null;
  };
  /** How many query rows we hold, so the UI can warn about thin data. */
  queryRows: number;
}

/**
 * One site's workspace, or null.
 *
 * Scoped by owner, and returns null both for "no such site" and "not yours" —
 * the same answer on purpose, because distinguishing them tells an attacker
 * which site ids are real.
 */
export async function loadSiteOverview(siteId: string): Promise<SiteOverview | null> {
  const session = await getSession();
  if (!session) return null;

  const operator = await isOperator();

  const site = await prisma.site.findFirst({
    where: operator ? { id: siteId } : { id: siteId, ownerId: session.user.id },
    include: {
      propertyAccess: {
        select: {
          propertyUrl: true,
          account: { select: { email: true, lastError: true } },
        },
      },
    },
  });

  if (!site) return null;

  const latestCrawl = await prisma.crawlRun.findFirst({
    where: { siteId },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      score: true,
      status: true,
      summary: true,
      pagesCrawled: true,
      createdAt: true,
    },
  });

  const queryRows = await prisma.queryPerformance.count({ where: { siteId } });

  // Last successful sync, so the panel can show recency without a second query.
  const lastRun = await prisma.syncRun.findFirst({
    where: { siteId, status: "COMPLETE" },
    orderBy: { startedAt: "desc" },
    select: { startedAt: true },
  });

  return {
    site: {
      id: site.id,
      origin: site.origin,
      name: site.name,
      pageLimit: site.pageLimit,
    },
    latestCrawl,
    gsc: {
      connected: Boolean(site.propertyAccess),
      propertyUrl: site.propertyAccess?.propertyUrl ?? null,
      accountEmail: site.propertyAccess?.account.email ?? null,
      lastSyncAt: lastRun?.startedAt ?? null,
      lastError: site.propertyAccess?.account.lastError ?? null,
      note: site.syncNote,
      aiConsentGranted: site.aiConsentGranted,
      aiConsentAt: site.aiConsentAt,
      aiConsentBy: site.aiConsentBy,
    },
    queryRows,
  };
}

/** Load stored performance rows as engine input, newest window first. */
export async function loadQueryRows(siteId: string): Promise<
  { page: string; query: string; position: number; clicks: number; impressions: number; ctr: number }[]
> {
  return prisma.queryPerformance.findMany({
    where: { siteId },
    select: { page: true, query: true, position: true, clicks: true, impressions: true, ctr: true },
  });
}

/**
 * Cross-reference strategy findings with technical audit findings.
 *
 * This is the join that makes the two halves worth having together. A CTR
 * deficit on a page that also has a broken canonical is not two findings, it is
 * one problem where fixing only half will show no result — and a client who
 * spends an hour on the title and sees nothing will conclude the tool is wrong.
 */
export interface CombinedFinding {
  opportunity: Opportunity;
  /** Technical issues on the same page, most severe first. */
  technicalIssues: { ruleCode: string; severity: Severity; message: string }[];
  /** True when both halves flag the same page. */
  compounded: boolean;
}

export async function loadCombinedFindings(
  siteId: string,
  limit = 12,
): Promise<CombinedFinding[]> {
  const rows = await loadQueryRows(siteId);
  const opportunities = findOpportunities(rows);

  const latestCrawl = await prisma.crawlRun.findFirst({
    where: { siteId, status: "COMPLETE" },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });

  if (!latestCrawl || opportunities.length === 0) {
    return opportunities.slice(0, limit).map((opportunity) => ({
      opportunity,
      technicalIssues: [],
      compounded: false,
    }));
  }

  // Pull every issue for the crawled pages once, then index by URL. Doing this
  // per opportunity would issue one query per finding.
  const issues = await prisma.issue.findMany({
    where: { crawlRunId: latestCrawl.id, pageId: { not: null } },
    include: { page: { select: { url: true } } },
  });

  const byUrl = new Map<string, { ruleCode: string; severity: Severity; message: string }[]>();
  for (const issue of issues) {
    const url = issue.page?.url;
    if (!url) continue;
    const list = byUrl.get(url) ?? [];
    list.push({
      ruleCode: issue.ruleCode,
      severity: issue.severity as Severity,
      message: issue.message,
    });
    byUrl.set(url, list);
  }

  const severityOrder: Severity[] = ["CRITICAL", "HIGH", "MEDIUM", "LOW", "INFO"];

  return opportunities.slice(0, limit).map((opportunity) => {
    const technicalIssues = opportunity.pages
      .flatMap((url) => byUrl.get(url) ?? [])
      .sort(
        (a, b) =>
          severityOrder.indexOf(a.severity) - severityOrder.indexOf(b.severity),
      );

    return {
      opportunity,
      technicalIssues,
      compounded: technicalIssues.length > 0,
    };
  });
}

/** All sites with their most recent crawl, for the dashboard. */
/**
 * Every site the caller is allowed to see.
 *
 * Scoped by owner. This used to be an unfiltered `findMany`, which meant the
 * dashboard showed every site in the database to anyone who loaded it — correct
 * for a single operator, and a data leak the moment a second customer exists,
 * since it exposes one agency's clients' Search Console queries.
 *
 * The operator sees unowned sites too, so rows that predate the ownership
 * migration stay claimable rather than invisible.
 */
export async function loadAllSites() {
  const session = await getSession();
  const operator = await isOperator();

  const sites = await prisma.site.findMany({
    where: session
      ? operator
        ? {}
        : { ownerId: session.user.id }
      : // No session: return nothing rather than everything.
        { id: "__none__" },
    orderBy: { createdAt: "desc" },
    include: {
      crawlRuns: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { id: true, score: true, status: true, createdAt: true, pagesCrawled: true },
      },
      propertyAccess: { select: { account: { select: { lastUsedAt: true } } } },
      _count: { select: { queryRows: true } },
    },
  });

  return sites.map((site) => ({
    id: site.id,
    origin: site.origin,
    name: site.name,
    latestCrawl: site.crawlRuns[0] ?? null,
    gscConnected: Boolean(site.propertyAccess),
    lastSyncAt: site.propertyAccess?.account.lastUsedAt ?? null,
    queryRows: site._count.queryRows,
  }));
}