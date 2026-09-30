/**
 * Strategy report CLI — turns GSC-shaped data into a prioritised action plan.
 *
 * Usage:
 *   npm run strategy -- https://techiadigital.com ./data/gsc-export.json
 *   npm run strategy -- https://techiadigital.com ./data.json "We build websites for SMEs in the DACH region"
 *
 * The JSON input is the Search Console performance export, in the shape
 * `normaliseGscExport` accepts (see ./gsc.ts). This keeps the tool usable
 * before any OAuth is wired up: export the CSV/JSON from the GSC UI and point
 * this at it.
 */

import { readFile } from "node:fs/promises";
import { generateStrategy } from "../src/lib/intel/strategy";
import { normaliseGscExport } from "../src/lib/intel/gsc";
import { findOpportunities } from "../src/lib/intel/opportunities";

async function main() {
  const [origin, dataPath, businessContext] = process.argv.slice(2);

  if (!origin || !dataPath) {
    console.error(
      "Usage: npm run strategy -- <origin> <gsc-export.json> [businessContext]",
    );
    process.exit(1);
  }

  const raw = await readFile(dataPath, "utf8");
  const rows = normaliseGscExport(raw, origin);

  console.log(`Loaded ${rows.length} query rows from ${dataPath}\n`);

  const opportunities = findOpportunities(rows);
  console.log(`Found ${opportunities.length} opportunities:\n`);

  for (const [index, opportunity] of opportunities.entries()) {
    const { score, type, title, impressions, estimatedMonthlyClicks } = opportunity;
    console.log(
      `${String(index + 1).padStart(2)}. [${score.toFixed(0)}] ${type} — ${title} ` +
        `(${impressions.toLocaleString()} impressions, ~+${estimatedMonthlyClicks}/mo)`,
    );
    console.log(`    ${opportunity.pages.join(", ")}`);
    console.log(`    queries: ${opportunity.queries.slice(0, 3).join(", ")}`);
    console.log("");
  }

  if (opportunities.length === 0) {
    console.log("No opportunities found. Not enough data to produce a plan.");
    return;
  }

  console.log("Generating strategy report…\n");

  const report = await generateStrategy({
    opportunities,
    origin,
    businessContext,
  });

  console.log("=".repeat(72));
  console.log(report.summary);
  console.log("=".repeat(72));

  for (const [index, brief] of report.briefs.entries()) {
    console.log(`\n${index + 1}. [${brief.effort}] ${brief.headline}`);
    console.log(`   Change:    ${brief.change}`);
    console.log(`   Impact:    ${brief.impact}`);
    console.log(`   Confidence: ${brief.confidence}%`);
    console.log(`   URLs:      ${brief.urls.join(", ")}`);
    for (const assumption of brief.assumptions) {
      console.log(`   Caveat:    ${assumption}`);
    }
  }

  if (report.declined.length > 0) {
    console.log(`\n${"=".repeat(72)}\nDECLINED — recommended against:\n`);
    for (const item of report.declined) {
      console.log(`  ✗ ${item.recommendation}`);
      console.log(`    ${item.reason}\n`);
    }
  }

  if (report.dataGaps.length > 0) {
    console.log(`${"=".repeat(72)}\nDATA GAPS — what would improve this analysis:\n`);
    for (const gap of report.dataGaps) console.log(`  • ${gap}`);
    console.log("");
  }
}

main().catch((error: unknown) => {
  console.error("Strategy generation failed:", error instanceof Error ? error.message : error);
  process.exit(1);
});