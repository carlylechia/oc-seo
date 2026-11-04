import { prisma } from "@/lib/db";
import { scoreBand } from "@/lib/audit/scoring";
import { SEVERITY_ORDER, type Severity } from "@/lib/audit/types";
import { brandIssues } from "@/lib/leads/brand-issues";
import { loadCombinedFindings } from "@/lib/site/overview";
import { loadKeywordInsights } from "@/lib/intel/keyword-service";
import { loadOwnProfile } from "@/lib/intel/competitor-service";
import {
  compareCompetitor,
  CompetitorProfileSchema,
} from "@/lib/intel/competitors";
import { loadLatestReport } from "@/lib/intel/strategy-service";
import { parseStoredReport } from "@/lib/intel/report-schema";
import { BRAND, COMPANY } from "@/lib/brand";

/**
 * The client-facing SEO report, assembled once and rendered anywhere.
 *
 * ## Why this is a model, not a page
 *
 * The same report is downloaded as a PDF and emailed as an attachment. If the
 * PDF renderer and the email template each queried the database, they would
 * drift: a section added to one would be missing from the other, and a customer
 * would receive a document that disagreed with the link in the message. So both
 * read this shape, and this file is the only place that decides what a report
 * contains.
 *
 * ## What "complete" means here
 *
 * Every client-facing section the workspace can show, in the order a reader
 * needs it: the score, the shortlist to act on, the technical evidence behind
 * it, measured opportunities, keyword hypotheses, competitor context and — when
 * one has been generated — the AI strategy plan. Sections with no data are
 * omitted rather than rendered empty, because an empty heading reads as a
 * finding ("nothing here") when the truth is usually "not measured yet".
 *
 * ## What it deliberately does not do
 *
 * It does not invent figures. A missing score stays missing, an unmeasured
 * search volume stays null, and every limitation that matters to a client is
 * written into `limitations` so the PDF and the email cannot quietly drop it.
 */

export interface ReportIssueGroup {
  ruleCode: string;
  severity: Severity;
  message: string;
  /** Pages this rule fired on, deduplicated. */
  count: number;
  pages: string[];
  evidence: string[];
}

export interface ReportOpportunity {
  type: string;
  title: string;
  score: number;
  impressions: number;
  clicks: number;
  estimatedMonthlyClicks: number;
  action: string;
  rationale: string;
  pages: string[];
}

export interface ReportKeyword {
  phrase: string;
  score: number;
  action: string;
  source: string;
  impressions: number;
  clicks: number;
  position: number | null;
  estimatedMonthlyClicks: number | null;
  rationale: string;
  actionText: string;
}

export interface ReportCompetitor {
  label: string;
  score: number | null;
  pagesCrawled: number;
  headlines: string[];
  caveat: string | null;
}

export interface ReportStrategy {
  summary: string;
  briefs: {
    headline: string;
    change: string;
    impact: string;
    effort: string;
    confidence: number;
    urls: string[];
  }[];
  declined: { recommendation: string; reason: string }[];
  dataGaps: string[];
  createdAt: Date;
  model: string | null;
}

export interface ReportModel {
  brand: string;
  company: string;
  site: {
    id: string;
    origin: string;
    hostname: string;
    name: string | null;
  };
  generatedAt: Date;
  crawl: {
    id: string;
    status: string;
    score: number | null;
    band: { label: string; tone: string };
    pagesCrawled: number;
    pagesFailed: number;
    createdAt: Date;
  } | null;
  counts: {
    /** Individual findings, including repeats across pages. */
    issues: number;
    /** Distinct rules — the number of things to actually do. */
    rules: number;
    bySeverity: { severity: Severity; count: number }[];
  };
  topActions: string[];
  technical: ReportIssueGroup[];
  opportunities: ReportOpportunity[];
  keywords: ReportKeyword[];
  competitorNote: string | null;
  competitors: ReportCompetitor[];
  strategy: ReportStrategy | null;
  limitations: string[];
}

/** The minimum an issue needs for grouping; keeps this pure and testable. */
export interface RawIssue {
  ruleCode: string;
  severity: Severity;
  message: string;
  detail: unknown;
  pageUrl: string | null;
}

/**
 * Collapse repeated findings into one item per rule.
 *
 * Forty pages missing a title is one thing to fix, not forty. The group keeps
 * every distinct URL because a client will ask "which pages?", and the evidence
 * comes from the first instance with usable detail — the rules write the same
 * shape for every instance, so showing all forty would be noise.
 */
export function groupIssues(issues: RawIssue[]): ReportIssueGroup[] {
  const byRule = new Map<string, ReportIssueGroup & { pageSet: Set<string> }>();

  for (const issue of issues) {
    const existing = byRule.get(issue.ruleCode);
    if (existing) {
      existing.count += 1;
      if (issue.pageUrl) existing.pageSet.add(issue.pageUrl);
      if (existing.evidence.length === 0) {
        existing.evidence = brandIssues(issue.detail);
      }
      continue;
    }

    byRule.set(issue.ruleCode, {
      ruleCode: issue.ruleCode,
      severity: issue.severity,
      message: issue.message,
      count: 1,
      pages: [],
      evidence: brandIssues(issue.detail),
      pageSet: issue.pageUrl ? new Set([issue.pageUrl]) : new Set(),
    });
  }

  return [...byRule.values()]
    .map(({ pageSet, ...group }) => ({
      ...group,
      pages: [...pageSet].sort(),
    }))
    .sort((a, b) => {
      const bySeverity =
        SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity);
      return bySeverity !== 0 ? bySeverity : a.ruleCode.localeCompare(b.ruleCode);
    });
}

/** Severity totals across individual findings, worst first, zeroes removed. */
export function severityCounts(
  issues: { severity: Severity }[],
): { severity: Severity; count: number }[] {
  const counts = new Map<Severity, number>();
  for (const issue of issues) {
    counts.set(issue.severity, (counts.get(issue.severity) ?? 0) + 1);
  }
  return SEVERITY_ORDER.filter((severity) => (counts.get(severity) ?? 0) > 0).map(
    (severity) => ({ severity, count: counts.get(severity) ?? 0 }),
  );
}

/**
 * The five things to do first.
 *
 * Measured opportunities win, because they carry a traffic estimate. With no
 * Search Console data the technical findings are all we can honestly rank, and
 * they are already sorted worst-first. Never padded to five: a short list is a
 * true statement about a clean site.
 */
export function chooseTopActions(
  opportunities: ReportOpportunity[],
  technical: ReportIssueGroup[],
  limit = 5,
): string[] {
  const fromOpportunities = opportunities
    .map((opportunity) => opportunity.action)
    .filter((action) => action.trim().length > 0);

  if (fromOpportunities.length > 0) {
    return fromOpportunities.slice(0, limit);
  }

  return technical
    .map((group) => group.message)
    .filter((message) => message.trim().length > 0)
    .slice(0, limit);
}

/**
 * Limitations that must travel with every report.
 *
 * These are not legal boilerplate. Each one names a thing a reader might
 * otherwise assume the report measured — and every one of them has been a
 * support conversation waiting to happen.
 */
export function reportLimitations(hasStrategy: boolean): string[] {
  const limitations = [
    "This report describes issues that can be verified from page source. It is not a prediction of rankings.",
    "Estimated monthly clicks are extrapolated from published CTR benchmarks, not measured outcomes.",
    "Backlinks, domain authority and content quality are not things a crawler can read, so they are not scored here.",
    "Search volume is shown only when a paid provider has measured it. An unmeasured phrase is not a zero-volume phrase.",
  ];

  if (hasStrategy) {
    limitations.push(
      "The strategy plan is AI-generated from the evidence above. Its assumptions are listed with each recommendation, and confidence is the model's own estimate.",
    );
  }

  return limitations;
}

export interface BuildReportInput {
  site: { id: string; origin: string; name: string | null };
  generatedAt: Date;
  crawl: {
    id: string;
    status: string;
    score: number | null;
    pagesCrawled: number;
    pagesFailed: number;
    createdAt: Date;
  } | null;
  issues: RawIssue[];
  opportunities: ReportOpportunity[];
  keywords: ReportKeyword[];
  competitors: ReportCompetitor[];
  competitorNote: string | null;
  strategy: ReportStrategy | null;
}

/** Assemble the model from already-loaded rows. Pure, so tests need no database. */
export function buildReportModel(input: BuildReportInput): ReportModel {
  const technical = groupIssues(input.issues);
  const band = scoreBand(input.crawl?.score ?? 0);

  return {
    brand: BRAND,
    company: COMPANY,
    site: {
      id: input.site.id,
      origin: input.site.origin,
      hostname: hostnameOf(input.site.origin),
      name: input.site.name,
    },
    generatedAt: input.generatedAt,
    crawl: input.crawl
      ? {
          ...input.crawl,
          band: { label: band.label, tone: band.tone },
        }
      : null,
    counts: {
      issues: input.issues.length,
      rules: technical.length,
      bySeverity: severityCounts(input.issues),
    },
    topActions: chooseTopActions(input.opportunities, technical),
    technical,
    opportunities: input.opportunities,
    keywords: input.keywords,
    competitorNote: input.competitorNote,
    competitors: input.competitors,
    strategy: input.strategy,
    limitations: reportLimitations(Boolean(input.strategy)),
  };
}

/** A filesystem-safe filename shared by the download and the email attachment. */
export function reportFilename(hostname: string, generatedAt: Date): string {
  const safeHost = hostname.replace(/[^a-z0-9.-]+/gi, "-").replace(/^-+|-+$/g, "");
  const date = generatedAt.toISOString().slice(0, 10);
  return `teChia-SEO-${safeHost || "report"}-${date}.pdf`;
}

function hostnameOf(origin: string): string {
  try {
    return new URL(origin).hostname;
  } catch {
    return origin;
  }
}

/** The crawl a report should describe: an explicit one, else the newest usable one. */
async function findCrawl(siteId: string, crawlRunId?: string | null) {
  const select = {
    id: true,
    status: true,
    score: true,
    pagesCrawled: true,
    pagesFailed: true,
    createdAt: true,
  } as const;

  if (crawlRunId) {
    return prisma.crawlRun.findFirst({
      where: { id: crawlRunId, siteId },
      select,
    });
  }

  const complete = await prisma.crawlRun.findFirst({
    where: { siteId, status: "COMPLETE" },
    orderBy: { createdAt: "desc" },
    select,
  });
  if (complete) return complete;

  // A failed or in-progress crawl is still worth reporting on: the reader needs
  // to know it did not complete, which is different from "no crawl at all".
  return prisma.crawlRun.findFirst({
    where: { siteId },
    orderBy: { createdAt: "desc" },
    select,
  });
}

/**
 * Load everything a report can contain for one site.
 *
 * Authorisation is the caller's job. This function answers "what is there?",
 * and the route handlers check ownership first — putting the tenancy check in
 * two places is how one of them ends up missing it.
 */
export async function loadSiteReport(input: {
  siteId: string;
  crawlRunId?: string | null;
  generatedAt?: Date;
}): Promise<ReportModel | null> {
  const site = await prisma.site.findUnique({
    where: { id: input.siteId },
    select: { id: true, origin: true, name: true },
  });
  if (!site) return null;

  const crawl = await findCrawl(site.id, input.crawlRunId);

  // An explicitly requested crawl that does not belong to this site is a
  // request for something that is not here — not an invitation to quietly
  // report on a different crawl. The route has already checked ownership.
  if (input.crawlRunId && !crawl) return null;

  const [issueRows, findings, keywordInsight, ownProfile, competitorRows, strategyRow] =
    await Promise.all([
      crawl
        ? prisma.issue.findMany({
            where: { crawlRunId: crawl.id },
            include: { page: { select: { url: true } } },
          })
        : Promise.resolve([]),
      loadCombinedFindings(site.id, 10),
      loadKeywordInsights(site.id),
      loadOwnProfile(site.id),
      prisma.competitor.findMany({
        where: { siteId: site.id },
        orderBy: { createdAt: "asc" },
        select: {
          name: true,
          origin: true,
          snapshots: {
            orderBy: { createdAt: "desc" },
            take: 1,
            select: {
              score: true,
              pagesCrawled: true,
              pagesFailed: true,
              topics: true,
              issueCounts: true,
              createdAt: true,
            },
          },
        },
      }),
      loadLatestReport(site.id),
    ]);

  const issues: RawIssue[] = issueRows.map((issue) => ({
    ruleCode: issue.ruleCode,
    severity: issue.severity as Severity,
    message: issue.message,
    detail: issue.detail,
    pageUrl: issue.page?.url ?? null,
  }));

  const opportunities: ReportOpportunity[] = findings.map(({ opportunity }) => ({
    type: opportunity.type,
    title: opportunity.title,
    score: opportunity.score,
    impressions: opportunity.impressions,
    clicks: opportunity.clicks,
    estimatedMonthlyClicks: opportunity.estimatedMonthlyClicks,
    action: opportunity.action,
    rationale: opportunity.rationale,
    pages: opportunity.pages,
  }));

  // Measured keywords first, then a short tail of crawl hypotheses. The same
  // rule the workspace uses: never let unmeasured phrases displace a measured
  // query, and never imply the two are equally evidenced.
  const measuredKeywords = keywordInsight.opportunities.filter(
    (keyword) => keyword.source === "GSC",
  );
  const hypotheses = keywordInsight.opportunities.filter(
    (keyword) => keyword.source !== "GSC",
  );
  const keywords: ReportKeyword[] = [...measuredKeywords, ...hypotheses.slice(0, 6)]
    .slice(0, 14)
    .map((keyword) => ({
      phrase: keyword.phrase,
      score: keyword.score,
      action: keyword.action,
      source: keyword.source,
      impressions: keyword.impressions,
      clicks: keyword.clicks,
      position: keyword.position,
      estimatedMonthlyClicks: keyword.estimatedMonthlyClicks,
      rationale: keyword.rationale,
      actionText: keyword.action_,
    }));

  const competitors: ReportCompetitor[] = [];
  let competitorNote: string | null = null;

  for (const competitor of competitorRows) {
    const snapshot = competitor.snapshots[0];
    if (!snapshot) continue;

    const label = competitor.name ?? hostnameOf(competitor.origin);
    const parsed = CompetitorProfileSchema.safeParse({
      label,
      score: snapshot.score ?? 0,
      pagesCrawled: snapshot.pagesCrawled,
      pagesFailed: snapshot.pagesFailed,
      topics: Array.isArray(snapshot.topics) ? snapshot.topics : [],
      issueCounts:
        snapshot.issueCounts && typeof snapshot.issueCounts === "object"
          ? snapshot.issueCounts
          : {},
    });

    if (!parsed.success) {
      competitorNote =
        "A saved competitor comparison could not be read, so it is left out rather than shown partially.";
      continue;
    }

    let headlines: string[] = [];
    let caveat: string | null = null;
    if (ownProfile) {
      const comparison = compareCompetitor(ownProfile, parsed.data);
      headlines = comparison.comparisons.slice(0, 3).map((item) => item.headline);
      caveat = comparison.caveat;
    } else {
      caveat =
        "Your own site has no completed crawl to compare against yet, so only the competitor's headline figures are shown.";
    }

    competitors.push({
      label,
      score: snapshot.score,
      pagesCrawled: snapshot.pagesCrawled,
      headlines,
      caveat,
    });
  }

  const storedStrategy = strategyRow ? parseStoredReport(strategyRow) : null;
  const strategy: ReportStrategy | null = storedStrategy
    ? {
        summary: storedStrategy.summary,
        briefs: storedStrategy.briefs,
        declined: storedStrategy.declined,
        dataGaps: storedStrategy.dataGaps,
        createdAt: storedStrategy.createdAt,
        model: storedStrategy.model,
      }
    : null;

  return buildReportModel({
    site,
    generatedAt: input.generatedAt ?? new Date(),
    crawl,
    issues,
    opportunities,
    keywords,
    competitors,
    competitorNote,
    strategy,
  });
}
