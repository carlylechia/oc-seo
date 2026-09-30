/**
 * Seed Search Console performance data for local UI testing.
 *
 * Goes through the same normalisation path as a real sync, so what appears on
 * screen is produced by the production code rather than hand-written rows.
 *
 * Usage: npx tsx scripts/seed-gsc.ts <siteId> [csvPath]
 */

import { readFileSync } from "node:fs";
import { prisma } from "../src/lib/db";
import { normaliseGscExport } from "../src/lib/intel/gsc";
import { findOpportunities } from "../src/lib/intel/opportunities";

async function main() {
  const [siteId, csvPath = "data/sample-gsc.csv"] = process.argv.slice(2);

  if (!siteId) {
    console.error("Usage: npx tsx scripts/seed-gsc.ts <siteId> [csvPath]");
    process.exit(1);
  }

  const site = await prisma.site.findUnique({ where: { id: siteId } });
  if (!site) {
    console.error(`No site with id ${siteId}. Run an audit first.`);
    process.exit(1);
  }

  const rows = normaliseGscExport(readFileSync(csvPath, "utf8"), site.origin);

  const startDate = new Date();
  startDate.setUTCDate(startDate.getUTCDate() - 90);
  const endDate = new Date();

  // Replace rather than merge, so repeated seeding is idempotent.
  // The delegate is named after the model (QueryPerformance), not the
  // relation field on Site, which is `queryRows`.
  await prisma.queryPerformance.deleteMany({ where: { siteId } });

  await prisma.queryPerformance.createMany({
    data: rows.map((row) => ({
      siteId,
      page: row.page,
      query: row.query,
      position: row.position,
      clicks: row.clicks,
      impressions: row.impressions,
      ctr: row.ctr,
      startDate,
      endDate,
    })),
  });

  const opportunities = findOpportunities(rows);

  console.log(`Seeded ${rows.length} performance rows for ${site.origin}`);
  console.log(`Computed ${opportunities.length} opportunities:\n`);

  for (const [index, opportunity] of opportunities.slice(0, 8).entries()) {
    console.log(
      `${String(index + 1).padStart(2)}. [${opportunity.score.toFixed(0)}] ` +
        `${opportunity.type.padEnd(19)} ~${opportunity.pages[0]?.replace(site.origin, "")}`,
    );
  }

  console.log(`\nView at http://localhost:3000/sites/${siteId}`);

  await prisma.$disconnect();
}

main().catch((error: unknown) => {
  console.error("Seed failed:", error);
  process.exit(1);
});