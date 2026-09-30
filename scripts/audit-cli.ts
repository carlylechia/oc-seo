/**
 * CLI audit runner — the fastest way to test the engine without the UI.
 *
 * Usage:
 *   npm run audit:cli -- https://techiadigital.com
 *   npm run audit:cli -- https://techiadigital.com 50
 */

import { crawlAndAudit } from "../src/lib/audit/crawler";
import { AuditRequestSchema } from "../src/lib/audit/input";
import { SEVERITY_ORDER, type Severity } from "../src/lib/audit/types";
import { scoreBand } from "../src/lib/audit/scoring";

async function main() {
  const [url, maxPagesArg] = process.argv.slice(2);

  if (!url) {
    console.error("Usage: npm run audit:cli -- <url> [maxPages]");
    process.exit(1);
  }

  const maxPages = maxPagesArg ? Number.parseInt(maxPagesArg, 10) : 25;

  const request = AuditRequestSchema.safeParse({ url, maxPages });
  if (!request.success) {
    for (const issue of request.error.issues) {
      console.error(`Invalid input: ${issue.message}`);
    }
    process.exit(1);
  }

  console.log(`Auditing ${request.data.url} (up to ${request.data.maxPages} pages)…\n`);

  const started = Date.now();
  const report = await crawlAndAudit(request.data.url, {
    maxPages: request.data.maxPages,
    onProgress: ({ fetched, url: pageUrl, status }) => {
      process.stdout.write(`  [${fetched}] ${status ?? "ERR"} ${pageUrl}\n`);
    },
  });

  const elapsed = ((Date.now() - started) / 1000).toFixed(1);
  const band = scoreBand(report.score);

  console.log(`\n${"=".repeat(64)}`);
  console.log(`Site   ${report.origin}`);
  console.log(`Score  ${report.score}/100  (${band.label})`);
  console.log(`Pages  ${report.pagesCrawled} analysed, ${report.pagesFailed} failed`);
  console.log(`Time   ${elapsed}s`);
  console.log(`${"=".repeat(64)}\n`);

  console.log("By severity:");
  for (const severity of SEVERITY_ORDER) {
    const count = report.countsBySeverity[severity as Severity] ?? 0;
    if (count > 0) console.log(`  ${severity.padEnd(9)} ${count}`);
  }

  // Group by rule so repeated findings read as one actionable item.
  const byRule = new Map<string, number>();
  for (const [ruleCode, count] of Object.entries(report.countsByRule)) {
    byRule.set(ruleCode, count);
  }

  console.log("\nFindings by rule:");
  for (const [ruleCode, count] of [...byRule.entries()].sort((a, b) => b[1] - a[1])) {
    const sample = report.issues.find((issue) => issue.ruleCode === ruleCode);
    console.log(`  ${count > 1 ? `[${count}]` : "   "} ${ruleCode}`);
    console.log(`        ${sample?.message ?? ""}`);
  }
}

main().catch((error: unknown) => {
  console.error("Audit failed:", error instanceof Error ? error.message : error);
  process.exit(1);
});