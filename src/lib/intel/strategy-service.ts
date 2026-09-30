import { prisma } from "@/lib/db";
import { generateStrategy, MissingApiKeyError } from "@/lib/intel/strategy";
import { findOpportunities, type Opportunity } from "@/lib/intel/opportunities";
import { loadQueryRows } from "@/lib/site/overview";
import type { StrategicReport } from "@/lib/intel/report";
import { Prisma } from "@/generated/prisma";

/**
 * Strategy report generation and storage.
 *
 * Reports are persisted rather than returned and discarded, because the useful
 * question six weeks later is "did we do what it said, and did it work?" — which
 * needs both the recommendation and the trend data side by side.
 */

export type StrategyErrorKind =
  | "NO_API_KEY"
  | "NO_DATA"
  | "GENERATION_FAILED";

export class StrategyError extends Error {
  constructor(
    message: string,
    readonly kind: StrategyErrorKind,
  ) {
    super(message);
    this.name = "StrategyError";
  }
}

/**
 * Build the opportunity list for a site.
 *
 * Throws NO_DATA rather than generating a plan from nothing: an LTM given a
 * brief with no evidence will confidently produce generic advice, and generic
 * advice is the thing we are trying not to sell.
 */
export async function buildOpportunities(siteId: string): Promise<Opportunity[]> {
  const rows = await loadQueryRows(siteId);
  if (rows.length === 0) {
    throw new StrategyError(
      "No Search Console data for this site yet. Connect and sync first — a " +
        "strategy without performance data is guesswork.",
      "NO_DATA",
    );
  }
  return findOpportunities(rows);
}

/** Generate and persist a strategy report. */
export async function createStrategyReport(input: {
  siteId: string;
  businessContext?: string;
  crawlRunId?: string;
}): Promise<{ id: string; report: StrategicReport }> {
  if (!process.env.OPENAI_API_KEY) {
    throw new StrategyError(
      "OPENAI_API_KEY is not set. The tool still ranks opportunities; only " +
        "the written plan is unavailable.",
      "NO_API_KEY",
    );
  }

  const opportunities = await buildOpportunities(input.siteId);
  if (opportunities.length === 0) {
    throw new StrategyError(
      "No opportunities found. Either the site is in good shape, or there is " +
        "not enough data to identify anything worth doing.",
      "NO_DATA",
    );
  }

  const site = await prisma.site.findUnique({
    where: { id: input.siteId },
    select: { origin: true },
  });
  if (!site) throw new StrategyError("Unknown site.", "NO_DATA");

  const report = await generateStrategy({
    opportunities,
    origin: site.origin,
    businessContext: input.businessContext,
  });

  const saved = await prisma.strategyReport.create({
    data: {
      siteId: input.siteId,
      crawlRunId: input.crawlRunId ?? null,
      summary: report.summary,
      briefs: report.briefs as unknown as Prisma.InputJsonValue,
      declined: report.declined as unknown as Prisma.InputJsonValue,
      dataGaps: report.dataGaps as unknown as Prisma.InputJsonValue,
      opportunityCount: opportunities.length,
      model: process.env.OPENAI_STRATEGY_MODEL ?? "gpt-4o",
    },
    select: { id: true },
  });

  return { id: saved.id, report };
}

/** The most recent report for a site, or null. */
export async function loadLatestReport(siteId: string) {
  return prisma.strategyReport.findFirst({
    where: { siteId },
    orderBy: { createdAt: "desc" },
  });
}

/** Report history, for comparing one run against the next. */
export async function loadReportHistory(siteId: string, limit = 10) {
  return prisma.strategyReport.findMany({
    where: { siteId },
    orderBy: { createdAt: "desc" },
    take: limit,
    select: {
      id: true,
      createdAt: true,
      summary: true,
      opportunityCount: true,
      model: true,
    },
  });
}

export { MissingApiKeyError };
