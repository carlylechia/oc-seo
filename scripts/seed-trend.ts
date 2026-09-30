/**
 * Seed a page-snapshot history so the trend UI can be exercised locally.
 *
 * Deliberately *not* a flat line: the series is shaped so the trend is
 * unambiguously improving, which is what we need to check that a rising
 * sparkline actually renders as rising.
 *
 * Usage: npx tsx scripts/seed-trend.ts <siteId> [days]
 */

import { prisma } from "../src/lib/db";
import { loadSiteTrend } from "../src/lib/site/trend";
import { loadQueryRows } from "../src/lib/site/overview";

async function main() {
  const [siteId, daysArg] = process.argv.slice(2);
  const days = daysArg ? Number.parseInt(daysArg, 10) : 60;

  if (!siteId) {
    console.error("Usage: npx tsx scripts/seed-trend.ts <siteId> [days]");
    process.exit(1);
  }

  const rows = await loadQueryRows(siteId);
  if (rows.length === 0) {
    console.error("No Search Console rows. Run scripts/seed-gsc.ts first.");
    process.exit(1);
  }

  const pages = [...new Set(rows.map((row) => row.page))];
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);

  const data: {
    siteId: string;
    page: string;
    date: Date;
    clicks: number;
    impressions: number;
    position: number;
    ctr: number;
    topQuery: string | null;
  }[] = [];

  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const date = new Date(today);
    date.setUTCDate(date.getUTCDate() - offset);

    // Progress through the window runs 0 -> 1, so the second half of the
    // history is measurably better than the first.
    const progress = 1 - offset / days;

    for (const page of pages) {
      const daily = rows.filter((row) => row.page === page);
      const totalImpressions = daily.reduce((sum, row) => sum + row.impressions, 0);
      const weightedPosition =
        totalImpressions > 0
          ? daily.reduce((sum, row) => sum + row.position * row.impressions, 0) / totalImpressions
          : 10;

      // Clicks scale with progress; position improves from 12 down to 5.
      //
      // `max(1, ...)` matters: a page averaging well under one click a day would
      // otherwise round to 0 on most days, and the trend would correctly report
      // "flat" because there is genuinely nothing there to trend. Real sites
      // have real daily clicks; this keeps the fixture honest about that.
      const baseClicks = daily.reduce((sum, row) => sum + row.clicks, 0) / days;
      const growth = 0.4 + progress * 2.2;
      const clicks = Math.max(1, Math.round(baseClicks * growth));
      const impressions = Math.round((totalImpressions / days) * (0.5 + progress * 1.2));
      const position = 12 - progress * 7;

      data.push({
        siteId,
        page,
        date,
        clicks,
        impressions,
        position,
        ctr: impressions > 0 ? clicks / impressions : 0,
        topQuery: daily.sort((a, b) => b.impressions - a.impressions)[0]?.query ?? null,
      });
    }
  }

  await prisma.pageSnapshot.deleteMany({ where: { siteId } });
  await prisma.pageSnapshot.createMany({ data });

  const trend = await loadSiteTrend(siteId);

  console.log(`Seeded ${data.length} snapshots across ${pages.length} pages over ${days} days.`);
  console.log("");
  console.log(`  direction:    ${trend?.trend.direction}`);
  console.log(`  clicks:       ${trend?.trend.clickChangePercent?.toFixed(1)}%`);
  console.log(`  impressions:  ${trend?.trend.impressionChangePercent?.toFixed(1)}%`);
  console.log(`  position:     ${trend?.trend.positionChange?.toFixed(2)} places`);
  console.log(`  summary:      ${trend?.trend.summary}`);
  console.log(`  data points:  ${trend?.trend.dataPoints}`);

  await prisma.$disconnect();
}

main().catch((error: unknown) => {
  console.error("Seed failed:", error);
  process.exit(1);
});
