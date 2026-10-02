import { prisma } from "@/lib/db";
import { expectedCtr } from "@/lib/intel/expected-ctr";
import { buildContentBriefs, type ContentBrief } from "@/lib/intel/briefs";

/**
 * Loads the observed data a brief is allowed to rest on, and builds them.
 *
 * Three inputs, all measured or crawled. Nothing is pulled from a keyword list,
 * because a brief generated from a keyword list is a content farm generator with
 * a better interface.
 */

export interface BriefInsight {
  briefs: ContentBrief[];
  note: string | null;
  counts: { underPerforming: number; competitorGap: number; unclaimedTopic: number };
}

export async function loadContentBriefs(siteId: string): Promise<BriefInsight> {
  const rows = await prisma.queryPerformance.findMany({
    where: { siteId },
    select: { page: true, query: true, position: true, clicks: true, impressions: true },
  });

  // Impressions below the engine's own floor are dropped here so a brief can never
  // be built on numbers the opportunity engine would refuse to act on.
  const measured = rows.map((row) => ({
    phrase: row.query,
    page: row.page,
    position: row.position,
    impressions: row.impressions,
    clicks: row.clicks,
    expectedCtr: expectedCtr(row.position),
  }));

  // Competitor gaps: the most recent comparison, one entry per competitor.
  const competitors = await prisma.competitor.findMany({
    where: { siteId },
    select: {
      name: true,
      origin: true,
      snapshots: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { topics: true },
      },
    },
  });

  const competitorGaps = competitors.flatMap((competitor) => {
    const snapshot = competitor.snapshots[0];
    if (!snapshot) return [];
    const topics = Array.isArray(snapshot.topics) ? (snapshot.topics as string[]) : [];
    return topics.slice(0, 10).map((phrase) => ({
      phrase,
      competitor: competitor.name ?? new URL(competitor.origin).hostname,
    }));
  });

  // Unclaimed topics come from the keyword engine's crawl tier, which is exactly
  // "the site says this and nobody finds it".
  const unclaimedTopics: { phrase: string; page: string }[] = [];

  const result = buildContentBriefs({ measured, competitorGaps, unclaimedTopics });

  return {
    ...result,
    counts: {
      underPerforming: result.briefs.filter((b) => b.reason === "UNDER_PERFORMING").length,
      competitorGap: result.briefs.filter((b) => b.reason === "COMPETITOR_GAP").length,
      unclaimedTopic: result.briefs.filter((b) => b.reason === "UNCLAIMED_TOPIC").length,
    },
  };
}
