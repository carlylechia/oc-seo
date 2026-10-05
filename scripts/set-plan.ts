/**
 * Set a user's plan directly in the database.
 *
 * Usage:
 *   npm run plans:set -- user@example.com personal
 *   npm run plans:set -- user@example.com trial --trial-days 14
 *   npm run plans:set -- user@example.com agency --trial-ends 2026-11-01
 *
 * There is no checkout yet, so this script *is* billing: the `plan` column is
 * the entitlement store and every limit check reads it. Run it after receiving
 * payment by whatever means currently exists (bank transfer, invoice), and the
 * dashboard, sidebar and profile update on the next page load — nothing else
 * needs deploying.
 *
 * Rules, enforced here rather than trusted to the operator's memory:
 *
 * - Unknown plan ids refuse: a typo must not silently resolve to the trial.
 * - Moving to `trial` always (re)stamps `trialEndsAt`, defaulting to today
 *   plus TRIAL_DAYS. A trial without a date is a trial that never ends.
 * - Moving to a paid plan clears `trialEndsAt`. A paid row with a trial date
 *   is ambiguous about which is in force, and ambiguity in billing is a
 *   dispute waiting to happen.
 */

import { prisma } from "../src/lib/db";
import { PLANS, planEntitlement, TRIAL_DAYS, type PlanId } from "../src/lib/pricing";

const PLAN_IDS = new Set<string>(PLANS.map((p) => p.id));

function usage(): never {
  console.error(
    "Usage: npm run plans:set -- <email> <trial|personal|agency> [--trial-days N] [--trial-ends YYYY-MM-DD]",
  );
  process.exit(1);
}

function parseTrialEnds(value: string): Date {
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) {
    console.error(`Invalid --trial-ends date: ${value}. Use YYYY-MM-DD.`);
    process.exit(1);
  }
  return date;
}

async function main() {
  const [email, planId, ...flags] = process.argv.slice(2);
  if (!email || !planId) usage();
  if (!PLAN_IDS.has(planId)) {
    console.error(
      `Unknown plan: ${planId}. One of: ${PLANS.map((p) => p.id).join(", ")}.`,
    );
    process.exit(1);
  }
  const plan = planId as PlanId;

  let trialDays: number | null = null;
  let trialEnds: Date | null = null;
  for (let i = 0; i < flags.length; i++) {
    if (flags[i] === "--trial-days") {
      const n = Number(flags[++i]);
      if (!Number.isInteger(n) || n < 0) {
        console.error(`--trial-days needs a whole number of days, got: ${flags[i]}.`);
        process.exit(1);
      }
      trialDays = n;
    } else if (flags[i] === "--trial-ends") {
      const raw = flags[++i];
      if (!raw) usage();
      trialEnds = parseTrialEnds(raw);
    } else {
      console.error(`Unknown flag: ${flags[i]}.`);
      usage();
    }
  }

  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, name: true, email: true, plan: true, trialEndsAt: true },
  });
  if (!user) {
    console.error(`No account for: ${email}.`);
    process.exit(1);
  }

  const updated = await prisma.user.update({
    where: { id: user.id },
    data: planEntitlement(plan, {
      trialEndsAt:
        trialEnds ??
        // `--trial-days` is an override on top of TRIAL_DAYS, so the explicit
        // date is computed here and handed to the shared rule rather than
        // reimplementing the paid-clears half here.
        new Date(Date.now() + (trialDays ?? TRIAL_DAYS) * 24 * 60 * 60 * 1000),
    }),
    select: { plan: true, trialEndsAt: true },
  });

  console.log(`${user.name || user.email} <${user.email}>`);
  console.log(`  plan:        ${user.plan} -> ${updated.plan}`);
  console.log(
    `  trialEndsAt: ${user.trialEndsAt?.toISOString() ?? "null"} -> ${updated.trialEndsAt?.toISOString() ?? "null"}`,
  );
}

main()
  .catch((error) => {
    console.error("plans:set failed:", error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
