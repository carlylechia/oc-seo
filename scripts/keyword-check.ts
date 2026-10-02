/**
 * Exercise the keyword engine against real stored data.
 *
 * Run against a site that has both a crawl and Search Console rows:
 *
 *   npx tsx scripts/keyword-check.ts <siteId>
 *
 * Deliberately prints the raw output rather than a pass/fail, so the
 * classification can be eyeballed. A ranking engine that is wrong in a subtle
 * way still "works" — it just quietly recommends the wrong page.
 */
import { loadKeywordInsights } from "../src/lib/intel/keyword-service";

async function main() {
  const siteId = process.argv[2];
  if (!siteId) {
    console.error("usage: tsx scripts/keyword-check.ts <siteId>");
    process.exit(1);
  }

  const result = await loadKeywordInsights(siteId);

  console.log(
    `pages=${result.meta.pagesConsidered} queries=${result.meta.queriesConsidered} rows=${result.meta.rowsUsed}`,
  );
  if (result.note) console.log(`note: ${result.note}`);
  console.log(`\n${result.opportunities.length} opportunity(ies)\n`);

  for (const keyword of result.opportunities) {
    const stats =
      keyword.source === "GSC"
        ? `pos ${keyword.position}  ${keyword.impressions} imp  ${keyword.clicks} clicks  +${keyword.estimatedMonthlyClicks}/mo`
        : "no measurements";

    console.log(`${String(Math.round(keyword.score)).padStart(3)}  ${keyword.action.padEnd(18)} ${keyword.phrase}`);
    console.log(`     ${stats}`);
    console.log(`     ${keyword.basis}\n`);
  }

  process.exit(0);
}

main().catch((error: unknown) => {
  console.error("failed:", error);
  process.exit(1);
});
