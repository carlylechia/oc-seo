import { prisma } from "@/lib/db";
import { crawlAndAudit } from "@/lib/audit/crawler";
import { toOrigin } from "@/lib/audit/url";
import { AuditRequestSchema } from "@/lib/audit/input";
import {
  compareCompetitor,
  dedupeTopics,
  type CompetitorComparison,
  type CompetitorProfile,
} from "@/lib/intel/competitors";

/**
 * Competitor crawl and comparison.
 *
 * The competitor is crawled with `crawlAndAudit` — the same function, the same
 * rules, the same scoring — and the report is discarded rather than persisted.
 * That is what makes the comparison meaningful: two sites measured by one
 * instrument. Persisting a full Page/Issue tree per competitor would multiply
 * storage by every client and the comparison only reads the summary.
 *
 * Deliberately not persisted in full: a competitor's crawl is our analysis, not
 * their data we were given. We hold the summary, which is what the report needs.
 */

/** Pages crawled per competitor. Bounded because this is someone else's server. */
export const COMPETITOR_MAX_PAGES = 60;

const RULES_OF_INTEREST = [
  "structured_data.missing",
  "structured_data.invalid",
  "meta.title.missing",
  "meta.title.too_long",
  "meta.description.missing",
  "canonical.missing",
  "canonical.multiple",
  "heading.missing_h1",
  "heading.multiple_h1",
  "image.missing_alt",
  "image.no_dimensions",
  "internal.broken_link",
  "index.noindex",
] as const;

/**
 * Summarise a crawl report into the profile the comparison reads.
 *
 * Topics come from titles and h1/h2 only, for the same reason the keyword engine
 * ignores h3+: a topic is what a page says it is about, and h4 on a template-
 * driven page is a caption.
 */
function toProfile(
  report: Awaited<ReturnType<typeof crawlAndAudit>>,
  label: string,
): CompetitorProfile {
  const counts = new Map<string, number>();
  for (const issue of report.issues) {
    if (!RULES_OF_INTEREST.includes(issue.ruleCode as never)) continue;
    counts.set(issue.ruleCode, (counts.get(issue.ruleCode) ?? 0) + 1);
  }

  const topics = report.pageFacts
    .flatMap((page) => {
      const h1AndH2 = page.headings.filter((h) => h.level <= 2).map((h) => h.text);
      const title = page.title ? [page.title] : [];
      return [...title, ...h1AndH2];
    })
    .map((text) => text.toLowerCase().trim())
    // One or two words is not a subject; it is the site's name or a nav label.
    .filter((text) => text.length >= 4);

  return {
    label,
    score: report.score,
    pagesCrawled: report.pagesCrawled,
    pagesFailed: report.pagesFailed,
    topics: dedupeTopics(topics),
    issueCounts: Object.fromEntries(counts),
  };
}

/**
 * The client's own profile, from their most recent stored crawl.
 *
 * Read from the database rather than re-crawled: the comparison should describe
 * what we know about their site right now, and re-crawling would give a slightly
 * different answer every time the competitor is refreshed.
 */
export async function loadOwnProfile(siteId: string): Promise<CompetitorProfile | null> {
  const site = await prisma.site.findUnique({
    where: { id: siteId },
    select: {
      origin: true,
      crawlRuns: {
        where: { status: "COMPLETE" },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: {
          score: true,
          pagesCrawled: true,
          pagesFailed: true,
          pages: {
            select: { title: true, headings: true, wordCount: true },
          },
          issues: { select: { ruleCode: true } },
        },
      },
    },
  });

  const run = site?.crawlRuns[0];
  if (!site || !run) return null;

  const counts = new Map<string, number>();
  for (const issue of run.issues) {
    if (!RULES_OF_INTEREST.includes(issue.ruleCode as never)) continue;
    counts.set(issue.ruleCode, (counts.get(issue.ruleCode) ?? 0) + 1);
  }

  const topics = run.pages
    .flatMap((page) => {
      const h1AndH2 = readHeadings(page.headings).filter((h) => h.level <= 2);
      return [...(page.title ? [page.title] : []), ...h1AndH2.map((h) => h.text)];
    })
    .map((text) => text.toLowerCase().trim())
    .filter((text) => text.length >= 4);

  return {
    label: new URL(site.origin).hostname,
    score: run.score ?? 0,
    pagesCrawled: run.pagesCrawled,
    pagesFailed: run.pagesFailed,
    topics: dedupeTopics(topics),
    issueCounts: Object.fromEntries(counts),
  };
}

function readHeadings(raw: unknown): { level: number; text: string }[] {
  if (!Array.isArray(raw)) return [];
  const out: { level: number; text: string }[] = [];
  for (const entry of raw) {
    if (typeof entry === "string") {
      out.push({ level: 3, text: entry });
      continue;
    }
    if (!entry || typeof entry !== "object") continue;
    const record = entry as Record<string, unknown>;
    if (typeof record.text !== "string") continue;
    const level =
      typeof record.level === "number" && record.level >= 1 && record.level <= 6
        ? record.level
        : 3;
    out.push({ level, text: record.text });
  }
  return out;
}

export interface CompetitorResult {
  ok: boolean;
  comparison?: CompetitorComparison;
  error?: string;
}

/**
 * Crawl a competitor and compare it against the client's own latest crawl.
 *
 * Returns a result object rather than throwing, because a competitor site being
 * unreachable is an ordinary event — it happens, and the user needs to be told
 * which one and why, not shown a stack trace.
 */
export async function crawlAndCompareCompetitor(
  siteId: string,
  competitorUrl: string,
): Promise<CompetitorResult> {
  const you = await loadOwnProfile(siteId);
  if (!you) {
    return {
      ok: false,
      error: "Run an audit of your own site first — there is nothing to compare against yet.",
    };
  }

  // Same validation as any audit, so a competitor URL cannot be pointed at the
  // private network. A competitor is still a URL someone supplied over HTTP.
  const validated = AuditRequestSchema.safeParse({
    url: competitorUrl,
    maxPages: COMPETITOR_MAX_PAGES,
  });
  if (!validated.success) {
    return {
      ok: false,
      error: validated.error.issues[0]?.message ?? "That URL cannot be crawled.",
    };
  }

  // Computed once. `toOrigin` is nullable, and calling it three times meant three
  // separate null checks that could drift apart.
  const origin = toOrigin(validated.data.url);
  if (!origin) {
    return { ok: false, error: "That does not look like a website address." };
  }

  let them: CompetitorProfile;
  try {
    const report = await crawlAndAudit(validated.data.url, {
      maxPages: COMPETITOR_MAX_PAGES,
    });
    them = toProfile(report, new URL(origin).hostname);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Crawl failed";
    return { ok: false, error: `Could not crawl that site: ${message}` };
  }

  const comparison = compareCompetitor(you, them);

  // Store only the summary, and only the latest snapshot per competitor.
  await prisma.competitor.upsert({
    where: { siteId_origin: { siteId, origin } },
    create: { siteId, origin, name: them.label },
    update: { name: them.label },
  });

  const competitor = await prisma.competitor.findUniqueOrThrow({
    where: { siteId_origin: { siteId, origin } },
    select: { id: true },
  });

  await prisma.competitorSnapshot.create({
    data: {
      competitorId: competitor.id,
      score: them.score,
      pagesCrawled: them.pagesCrawled,
      pagesFailed: them.pagesFailed,
      topics: them.topics,
      issueCounts: them.issueCounts,
    },
  });

  // Bound the history. A monthly comparison does not need two years of snapshots,
  // and unbounded growth on a per-client basis is the kind of thing that only
  // shows up in a bill.
  await prisma.competitorSnapshot.deleteMany({
    where: {
      competitorId: competitor.id,
      createdAt: {
        lt: new Date(Date.now() - 180 * 24 * 60 * 60 * 1000),
      },
    },
  });

  return { ok: true, comparison };
}
