/**
 * Sync every connected site.
 *
 * Intended to be run by a scheduler — see `.github/workflows/sync.yml` for a
 * free cron, or run it locally with:
 *
 *   npm run sync:all
 *
 * Exits non-zero if any site failed, so a scheduler surfaces the problem instead
 * of silently reporting success.
 */

import { prisma } from "../src/lib/db";
import { syncSite } from "../src/lib/gsc/service";
import { loadSyncHealth } from "../src/lib/site/trend";

async function main() {
  const sites = await prisma.site.findMany({
    where: { propertyAccess: { isNot: null } },
    select: { id: true, origin: true },
  });

  if (sites.length === 0) {
    console.log("No sites are connected to Search Console. Nothing to sync.");
    return;
  }

  console.log(`Syncing ${sites.length} connected site(s)…\n`);

  let failures = 0;

  // Sequential on purpose. Running several syncs concurrently buys very little
  // and makes the output hard to read when something goes wrong.
  for (const site of sites) {
    process.stdout.write(`  ${site.origin} … `);

    try {
      const result = await syncSite(site.id);
      const health = await loadSyncHealth(site.id);
      console.log(`ok — ${result.rows.toLocaleString()} rows (${health.message})`);
    } catch (error) {
      failures += 1;
      const message = error instanceof Error ? error.message : "unknown error";
      console.log(`FAILED — ${message}`);
    }
  }

  console.log(
    failures === 0
      ? "\nAll sites synced."
      : `\n${failures} of ${sites.length} site(s) failed.`,
  );

  await prisma.$disconnect();

  if (failures > 0) process.exit(1);
}

main().catch((error: unknown) => {
  console.error("Sync-all failed:", error);
  process.exit(1);
});
