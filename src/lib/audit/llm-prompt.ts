/**
 * Build a copy/paste-ready prompt for a coding agent from audit results.
 *
 * The prompt is deliberately self-contained: a model receiving only this text
 * should be able to open the repository, find the relevant code, and implement
 * the fixes without asking follow-up questions. That means including the site,
 * the score, every finding with its severity and affected pages, and explicit
 * working rules rather than a bare list of issues.
 */

export interface LlmAuditIssue {
  severity: string;
  ruleCode: string;
  message: string;
  count?: number;
  pages: string[];
}

export interface LlmOpportunity {
  title: string;
  type: string;
  score: number;
  estimatedMonthlyClicks: number;
  action: string;
  pages: string[];
  technicalIssues?: string[];
}

export interface LlmPromptInput {
  origin: string;
  score?: number | null;
  summary?: string | null;
  issues?: LlmAuditIssue[];
  opportunities?: LlmOpportunity[];
}

const SEVERITY_ORDER = ["CRITICAL", "HIGH", "MEDIUM", "LOW", "INFO"];

function originHost(origin: string): string {
  try {
    return new URL(origin).hostname;
  } catch {
    return origin;
  }
}

function guidanceFor(ruleCode: string): string {
  const prefix = ruleCode.split(".")[0];
  switch (prefix) {
    case "meta":
      return "Fix in the template/component that renders <head>: titles 50-60 chars, descriptions 150-160 chars, unique per page, derived from page content. Add a fallback so no page ships without them.";
    case "heading":
      return "Ensure each page renders exactly one <h1> that describes the page, with a logical h2/h3 hierarchy. Fix in the page template, not per page.";
    case "canonical":
      return "Emit a self-referencing canonical link in <head> for every indexable page, using the normalised URL. Remove conflicting canonicals.";
    case "social":
      return "Add Open Graph and Twitter card tags (title, description, image, type) in <head>, with sensible defaults and absolute image URLs.";
    case "structured_data":
      return "Add valid JSON-LD for the page type (Article, Product, Organization, BreadcrumbList as appropriate). Validate with a schema parser; fix invalid blocks.";
    case "content":
      return "Expand thin pages with substantive, useful content or merge/noindex them. Do not pad with filler; add real information.";
    case "images":
      return "Add descriptive alt text and explicit width/height to images. Fix in the image component so it applies everywhere.";
    case "html":
      return "Add missing lang, charset and viewport declarations in the document shell so every page inherits them.";
    case "links":
      return "Fix internal link markup: remove accidental nofollow, add anchor text. Update the link component/template.";
    case "robots":
      return "Correct robots.txt directives and ensure it is reachable and references the sitemap.";
    case "sitemap":
      return "Generate and serve an XML sitemap covering all indexable URLs; reference it from robots.txt.";
    case "performance":
      return "Reduce document size and render-blocking resources; optimise images and defer non-critical scripts.";
    case "http":
      return "Resolve server errors and redirects; ensure the final URL returns 200.";
    default:
      return "Investigate the rule and apply the smallest correct fix at the template/component level so it covers all affected URLs.";
  }
}

export function buildLlmPrompt(input: LlmPromptInput): string {
  const host = originHost(input.origin);
  const lines: string[] = [];

  lines.push("# SEO implementation task");
  lines.push("");
  lines.push(
    "You are an expert SEO engineer. The block below is a complete audit of " +
      "`" +
      input.origin +
      "`" +
      ". Implement the changes that resolve every finding, prioritised by severity, " +
      "in a way that is safe, minimal, and preserves existing behaviour and tests.",
  );
  lines.push("");
  lines.push("## Site");
  lines.push(`- Origin: ${input.origin}`);
  lines.push(`- Host: ${host}`);
  if (input.score != null) lines.push(`- Technical score: ${input.score}/100`);
  if (input.summary) lines.push(`- Crawl summary: ${input.summary}`);
  lines.push("");
  lines.push("## Working rules");
  lines.push("1. Work in severity order: CRITICAL, then HIGH, MEDIUM, LOW, INFO.");
  lines.push("2. Prefer template/component-level fixes so a rule is fixed for every affected URL, not page by page.");
  lines.push("3. Make the smallest correct change that addresses the root cause; do not refactor unrelated code.");
  lines.push("4. Preserve public APIs, routes and existing tests; update tests only when behaviour intentionally changes.");
  lines.push("5. For content fields (titles, meta descriptions), derive sensible values from the page content and flag any that need human review.");
  lines.push("6. Run the project's typecheck, tests and build after each logical change and fix regressions before moving on.");
  lines.push("7. Report, for each finding: what you changed, which files, and any item you could not auto-fix.");
  lines.push("");

  const issues = (input.issues ?? []).slice().sort((a, b) => {
    const ai = SEVERITY_ORDER.indexOf(a.severity.toUpperCase());
    const bi = SEVERITY_ORDER.indexOf(b.severity.toUpperCase());
    return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi) || b.pages.length - a.pages.length;
  });

  if (issues.length > 0) {
    lines.push("## Technical findings");
    lines.push("");
    lines.push(
      `${issues.length} distinct rule${issues.length === 1 ? "" : "s"} failed across the crawled pages. ` +
        "Each entry lists the rule, its severity, how many pages were affected, the message, the affected URLs, and implementation guidance.",
    );
    lines.push("");

    for (const issue of issues) {
      const sev = issue.severity.toUpperCase();
      const count = issue.count ?? issue.pages.length;
      lines.push(`### [${sev}] ${issue.ruleCode} (${count} page${count === 1 ? "" : "s"})`);
      lines.push("");
      lines.push(`- Message: ${issue.message}`);
      if (issue.pages.length > 0) {
        lines.push("- Affected pages:");
        for (const page of issue.pages.slice(0, 50)) {
          lines.push(`  - ${page}`);
        }
        if (issue.pages.length > 50) {
          lines.push(`  - ...and ${issue.pages.length - 50} more`);
        }
      }
      lines.push(`- Implementation guidance: ${guidanceFor(issue.ruleCode)}`);
      lines.push("");
    }
  }

  const opportunities = input.opportunities ?? [];
  if (opportunities.length > 0) {
    lines.push("## Prioritised opportunities (Search Console + crawl)");
    lines.push("");
    lines.push(
      "These are ranked by expected traffic recovered per hour of work. Each includes the action to take and the pages involved.",
    );
    lines.push("");

    for (const opp of opportunities) {
      lines.push(`### ${opp.title} (score ${Math.round(opp.score)}/100, ~+${opp.estimatedMonthlyClicks} clicks/mo)`);
      lines.push("");
      lines.push(`- Type: ${opp.type}`);
      lines.push(`- Action: ${opp.action}`);
      if (opp.pages.length > 0) {
        lines.push("- Pages:");
        for (const page of opp.pages.slice(0, 20)) {
          lines.push(`  - ${page}`);
        }
        if (opp.pages.length > 20) {
          lines.push(`  - ...and ${opp.pages.length - 20} more`);
        }
      }
      if (opp.technicalIssues && opp.technicalIssues.length > 0) {
        lines.push("- Related technical issues:");
        for (const t of opp.technicalIssues) lines.push(`  - ${t}`);
      }
      lines.push("");
    }
  }

  if (issues.length === 0 && opportunities.length === 0) {
    lines.push("No findings to implement. The audit returned no issues.");
    lines.push("");
  }

  lines.push("## Deliverable");
  lines.push("1. A summary of the changes you made, grouped by finding.");
  lines.push("2. The list of files touched.");
  lines.push("3. Any finding you could not resolve automatically, with the reason and what human input is needed.");
  lines.push("");

  return lines.join("\n");
}
