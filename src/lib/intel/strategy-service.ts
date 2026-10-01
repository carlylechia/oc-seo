import { prisma } from "@/lib/db";
import { generateStrategy, MissingApiKeyError } from "@/lib/intel/strategy";
import { findOpportunities, type Opportunity } from "@/lib/intel/opportunities";
import { loadQueryRows } from "@/lib/site/overview";
import type { StrategicReport } from "@/lib/intel/report";
import { Prisma } from "@/generated/prisma";
import {
  evaluateConsent,
  AI_CONSENT_VERSION,
  type ConsentState,
} from "@/lib/intel/consent";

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
  | "NO_CONSENT"
  | "CONSENT_STALE"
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
 * Read the current consent state for a site.
 *
 * Consent lives on the Site rather than on the Google account, because it is
 * about *this site's* commercial data. A site can be reachable through more
 * than one Google account and consent must gate all of them.
 */
export async function loadConsentState(
  siteId: string,
): Promise<ConsentState | null> {
  const site = await prisma.site.findUnique({
    where: { id: siteId },
    select: { aiConsentGranted: true, aiConsentAt: true, aiConsentBy: true },
  });

  if (!site) return null;

  return {
    granted: site.aiConsentGranted,
    grantedAt: site.aiConsentAt,
    grantedBy: site.aiConsentBy,
    // The version is not stored separately; a granted consent is only valid if
    // it was granted under the current wording, which is what we write.
    version: site.aiConsentGranted ? AI_CONSENT_VERSION : null,
  };
}

/** Grant or revoke consent. Revocation clears the record entirely. */
export async function setConsent(input: {
  siteId: string;
  granted: boolean;
  /** Email of whoever is agreeing, for the record. */
  email: string;
}): Promise<ConsentState> {
  const site = await prisma.site.findUnique({
    where: { id: input.siteId },
    select: { id: true },
  });

  if (!site) {
    throw new StrategyError("Unknown site.", "NO_DATA");
  }

  await prisma.site.update({
    where: { id: input.siteId },
    data: input.granted
      ? {
          aiConsentGranted: true,
          aiConsentAt: new Date(),
          aiConsentBy: input.email,
        }
      : {
          // Clear rather than set false: a stale revoked record could be
          // mistaken for a live consent if a future migration defaulted it back.
          aiConsentGranted: false,
          aiConsentAt: null,
          aiConsentBy: null,
        },
  });

  // Re-read rather than constructing the state by hand: the stored value is the
  // record of truth, and assuming the write matched it would hide a bug.
  const state = await loadConsentState(input.siteId);
  if (!state) {
    throw new StrategyError("Consent could not be saved.", "NO_DATA");
  }
  return state;
}

/**
 * Build the opportunity list for a site.
 *
 * Throws NO_DATA rather than generating a plan from nothing: an LLM given a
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

  // Consent is enforced here, at the point where data would leave the system.
  // A UI-only check would be one refactor away from a privacy incident.
  const consent = await loadConsentState(input.siteId);
  const decision = evaluateConsent(
    consent ?? {
      granted: false,
      grantedAt: null,
      grantedBy: null,
      version: null,
    },
    { aiEnabled: true },
  );

  if (!decision.allowed) {
    throw new StrategyError(
      decision.reason,
      consent?.granted ? "CONSENT_STALE" : "NO_CONSENT",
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
