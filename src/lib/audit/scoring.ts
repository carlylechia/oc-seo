import {
  SEVERITY_ORDER,
  SEVERITY_WEIGHT,
  SeveritySchema,
  AuditReportSchema,
  type AuditReport,
  type Issue,
  type PageFacts,
  type Severity,
} from "./types";

/**
 * Turn findings into a 0-100 score.
 *
 * The model is deliberately simple and explainable: every issue costs points
 * according to severity, scaled by how many pages are affected rather than the
 * raw count. A single missing alt attribute on one page should not cost the
 * same as a missing alt attribute on all fifty.
 *
 * A flat penalty per *rule* keeps scores comparable as site size changes, which
 * matters because clients will absolutely ask why their score moved.
 */
export function calculateScore(
  issues: Issue[],
  pageCount: number,
): { score: number; countsBySeverity: Record<Severity, number>; countsByRule: Record<string, number> } {
  const countsBySeverity = Object.fromEntries(
    SEVERITY_ORDER.map((severity) => [severity, 0]),
  ) as Record<Severity, number>;

  const countsByRule: Record<string, number> = {};

  for (const issue of issues) {
    countsBySeverity[issue.severity] += 1;
    countsByRule[issue.ruleCode] = (countsByRule[issue.ruleCode] ?? 0) + 1;
  }

  if (issues.length === 0) {
    return { score: 100, countsBySeverity, countsByRule };
  }

  // Group by rule so a rule firing on every page is not 50x worse than one
  // firing on a single page.
  const penaltyByRule = new Map<string, number>();
  for (const [ruleCode, count] of Object.entries(countsByRule)) {
    // Weight comes from the most severe instance of the rule.
    const severity = SEVERITY_ORDER.find((level) => {
      const matching = issues.some((issue) => issue.ruleCode === ruleCode && issue.severity === level);
      return matching;
    });
    const weight = severity ? SEVERITY_WEIGHT[severity] : 1;
    // Saturating function: the marginal cost of the 20th duplicate is tiny.
    penaltyByRule.set(ruleCode, weight * Math.sqrt(count));
  }

  const totalPenalty = [...penaltyByRule.values()].reduce((sum, value) => sum + value, 0);

  // A perfectly clean single page and a perfectly clean 200-page site both
  // score 100; scale the penalty budget by page count so larger sites are not
  // mechanically punished for having more surface area.
  const penaltyBudget = 60 + Math.log2(Math.max(pageCount, 1)) * 12;

  const ratio = totalPenalty / penaltyBudget;
  const score = Math.round(100 - Math.min(100, ratio * 100));

  return { score: Math.max(0, Math.min(100, score)), countsBySeverity, countsByRule };
}

/** Assemble the final report object. */
export function scoreReport(input: {
  origin: string;
  pages: PageFacts[];
  issues: Issue[];
  pagesFailed: number;
}): AuditReport {
  const { origin, pages, issues, pagesFailed } = input;

  const { score, countsBySeverity, countsByRule } = calculateScore(issues, pages.length);

  // Group findings under the page that produced them. Site-scoped findings
  // have no pageUrl and are surfaced separately by the caller.
  const byPage = new Map<string, Issue[]>();
  for (const page of pages) byPage.set(page.url, []);

  for (const issue of issues) {
    if (issue.pageUrl && byPage.has(issue.pageUrl)) {
      byPage.get(issue.pageUrl)!.push(issue);
    }
  }

  const pageAudits = pages.map((page) => ({
    url: page.url,
    issues: byPage.get(page.url) ?? [],
  }));

  return AuditReportSchema.parse({
    origin,
    pages: pageAudits,
    issues,
    score,
    countsBySeverity,
    countsByRule,
    pagesCrawled: pages.length,
    pagesFailed,
  });
}

/** Human-readable band for a score, for the UI. */
export function scoreBand(score: number): { label: string; tone: "good" | "warn" | "bad" } {
  if (score >= 80) return { label: "Good", tone: "good" };
  if (score >= 50) return { label: "Needs work", tone: "warn" };
  return { label: "Poor", tone: "bad" };
}