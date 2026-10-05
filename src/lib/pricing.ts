/**
 * Pricing plans.
 *
 * This file is the *definition* of the commercial model, not a description of
 * one. The pricing page renders from it, the FAQ renders from it, and the
 * enforcement helpers are derived from the limits here — so the page cannot
 * advertise a number the code does not honour.
 *
 * ## Why nothing is charged for yet
 *
 * There is no payment processor. A plan is therefore something the *operator*
 * applies (see `scripts/set-plan.ts`), not something a visitor can buy — but
 * plans are fully enforced server-side: site counts, crawl sizes, sync
 * frequency, AI quotas and trial expiry are all checked at the API boundary
 * (`src/lib/security/plan-gate.ts`), and the trial runs in full.
 *
 * The alternative — building a checkout that silently does nothing — would be
 * worse than having none. A card form that never charges is a way to lose a
 * customer's trust and still get a support ticket about it.
 */

export type PlanId = "trial" | "personal" | "agency";

export interface Plan {
  id: PlanId;
  name: string;
  /** Shown as "£12" / "£29". Whole pounds; no pence anywhere on the site. */
  price: string;
  pricePer: string;
  /** One line, no marketing adjectives. */
  summary: string;

  /**
   * Hard limits. `null` means unlimited, which is stated in the UI rather than
   * rendered as a number.
   *
   * Named for what they count, not what tier they imply, so renaming a plan
   * cannot silently change a limit's meaning.
   */
  limits: {
    /** Sites tracked at once. */
    sites: number | null;
    /** Pages crawled per audit. */
    crawlPages: number | null;
    /** Searches synced per 24 hours. */
    syncsPerDay: number | null;
    /** Connected Search Console properties. */
    properties: number | null;
    /** AI strategy reports per month. */
    aiReportsPerMonth: number | null;
    /** Team members. 1 on every current tier; seat pricing is not modelled. */
    seats: number;
  };

  features: string[];
  /** The one thing that would make someone upgrade. */
  highlighted: boolean;

  /** Call to action. `null` means "not purchasable yet" — see the note above. */
  cta: string | null;
}

/**
 * Declared before PLANS because the trial's own summary quotes it. Getting this
 * order wrong is a runtime ReferenceError, not a type error, so it is pinned
 * here rather than left to chance.
 */
export const TRIAL_DAYS = 14;

export const PLANS: Plan[] = [
  {
    id: "trial",
    name: "Trial",
    price: "£0",
    pricePer: "for 14 days",
    summary:
      `Everything in Personal, free for ${TRIAL_DAYS} days, so you can judge the output on your own data before paying anything.`,
    limits: {
      sites: 1,
      crawlPages: 100,
      syncsPerDay: 1,
      properties: 1,
      aiReportsPerMonth: 2,
      seats: 1,
    },
    features: [
      "1 site",
      "100 pages per crawl",
      "1 Search Console sync per day",
      "2 AI strategy reports a month",
      "All 40+ technical checks",
      "No card required",
    ],
    highlighted: false,
    cta: "Start free trial",
  },
  {
    id: "personal",
    name: "Personal",
    price: "£12",
    pricePer: "per month",
    summary:
      "For one site or one person, running the tool every day and acting on the ranking.",
    limits: {
      sites: 3,
      // Deliberately finite even on a paid tier. A crawl is real compute
      // against someone else's server, and an uncapped one is a way to be
      // used as a crawler rather than a customer. This is the number to raise
      // first if it proves too tight.
      crawlPages: 500,
      syncsPerDay: 4,
      properties: 3,
      aiReportsPerMonth: 30,
      seats: 1,
    },
    features: [
      "3 sites",
      "500 pages per crawl",
      "4 Search Console syncs a day",
      "30 AI strategy reports a month",
      "Traffic-recovered-per-hour ranking",
      "Nightly automatic sync",
      "Email support",
    ],
    highlighted: true,
    cta: "Choose Personal",
  },
  {
    id: "agency",
    name: "Agency",
    price: "£29",
    pricePer: "per month",
    summary:
      "For client work. Connect once, then link each client's property as the retainer runs.",
    limits: {
      sites: null,
      crawlPages: 2000,
      syncsPerDay: 24,
      properties: null,
      aiReportsPerMonth: null,
      seats: 1,
    },
    features: [
      "Unlimited sites and properties",
      "2,000 pages per crawl",
      "24 syncs a day",
      "Unlimited AI strategy reports",
      "Multi-client Search Console linking",
      "Client-safe: your clients' query data never trains a model",
      "Priority support",
    ],
    highlighted: false,
    cta: "Talk to us",
  },
];

export function getPlan(id: PlanId): Plan {
  const plan = PLANS.find((p) => p.id === id);
  if (!plan) throw new Error(`Unknown plan: ${id}`);
  return plan;
}

/** The plan an operator assigns to a new account. */
export const DEFAULT_PLAN: PlanId = "trial";

/**
 * Where a trial stands, derived from the database row — never asserted.
 *
 * Paid plans report `not-trial` with no expiry because no renewal date is
 * stored: checkout does not exist yet, so any renewal wording would be
 * invented. When billing lands, this is where its date plugs in.
 *
 * The expiry falls back to `createdAt + TRIAL_DAYS` when `trialEndsAt` is
 * null, because accounts created before that column was backfilled have no
 * stored date — and "your trial started when your account did" is the only
 * honest reading of those rows.
 */
export type TrialState = "active" | "ends-today" | "expired" | "not-trial";

export interface TrialStatus {
  state: TrialState;
  /** Full days remaining. Null off-trial. */
  daysLeft: number | null;
  /** The date the trial ends, or null off-trial. */
  expiry: Date | null;
}

export function trialStatus(opts: {
  planId: PlanId;
  trialEndsAt: Date | null;
  createdAt: Date;
  now?: Date;
}): TrialStatus {
  if (opts.planId !== "trial") {
    return { state: "not-trial", daysLeft: null, expiry: null };
  }

  const expiry =
    opts.trialEndsAt ??
    new Date(opts.createdAt.getTime() + TRIAL_DAYS * 24 * 60 * 60 * 1000);
  const now = opts.now ?? new Date();
  // Full days remaining: an hour left reads as "ends today", not "1 day
  // left". `Math.ceil` would say the opposite, and the dashboard would wish
  // someone a day they do not have.
  const daysLeft = Math.floor(
    (expiry.getTime() - now.getTime()) / (24 * 60 * 60 * 1000),
  );

  if (daysLeft <= 0) {
    return {
      state: daysLeft === 0 ? "ends-today" : "expired",
      daysLeft,
      expiry,
    };
  }
  return { state: "active", daysLeft, expiry };
}

/**
 * The two columns a plan change writes, together, so no caller can write one
 * without the other.
 *
 * ## Why this exists
 *
 * Two invariants live here and both are billing rules, not preferences:
 *
 * - A trial always has an end date. A trial without one is a trial that never
 *   expires, which `trialStatus` cannot detect because it falls back to
 *   `createdAt + TRIAL_DAYS` — so a missing column reads as "expired long ago"
 *   on one code path and "fine" on another.
 * - A paid plan never has a trial date. A row carrying both is ambiguous about
 *   which is in force, and ambiguity in billing is a dispute.
 *
 * Every caller that moves a plan — `plans:set`, the admin plan route, approving
 * an upgrade request, provisioning an account — must write both. Four copies of
 * that rule existed before this function; the fifth would have been the one
 * that forgot the clearing half.
 *
 * @param trialEndsAt Explicit end date, for the rare case where it is not
 *   "now plus TRIAL_DAYS" (backdating a trial, or restoring a known date).
 */
export function planEntitlement(
  planId: PlanId,
  opts: { trialEndsAt?: Date; now?: Date } = {},
): { plan: PlanId; trialEndsAt: Date | null } {
  if (planId !== "trial") {
    return { plan: planId, trialEndsAt: null };
  }
  const now = opts.now ?? new Date();
  return {
    plan: planId,
    trialEndsAt:
      opts.trialEndsAt ?? new Date(now.getTime() + TRIAL_DAYS * 24 * 60 * 60 * 1000),
  };
}

/**
 * Whether an AI report is allowed, and why not when it isn't.
 *
 * Returns a reason rather than a bare boolean, because "upgrade" is only
 * actionable if the caller can say *which* limit was hit. The UI already has a
 * pattern for explaining a refusal, so it should get a sentence rather than a * boolean.
 */
export interface LimitResult {
  allowed: boolean;
  reason?: string;
}

export function checkAiReports(
  plan: Plan,
  usedThisMonth: number,
): LimitResult {
  const limit = plan.limits.aiReportsPerMonth;
  if (limit === null) return { allowed: true };

  if (usedThisMonth < limit) return { allowed: true };

  return {
    allowed: false,
    reason:
      plan.id === "trial"
        ? `The trial includes ${limit} AI reports a month. Reset on the 1st, or move to Personal for ${plan.name === "Trial" ? "unlimited reporting" : "more"}.`
        : `${plan.name} includes ${limit} AI reports a month and you have used them all.`,
  };
}

export function checkCrawlPages(plan: Plan, requested: number): LimitResult {
  const limit = plan.limits.crawlPages;
  if (limit === null) return { allowed: true };

  if (requested <= limit) return { allowed: true };

  return {
    allowed: false,
    reason: `${plan.name} crawls up to ${limit} pages per audit. You asked for ${requested}.`,
  };
}

export function checkSites(plan: Plan, current: number): LimitResult {
  const limit = plan.limits.sites;
  if (limit === null) return { allowed: true };

  if (current < limit) return { allowed: true };

  return {
    allowed: false,
    reason: `${plan.name} tracks ${limit} site${limit === 1 ? "" : "s"}. Remove one, or upgrade.`,
  };
}

/** Human-readable form of a limit, for the pricing table. */
export function formatLimit(value: number | null, noun: string): string {
  if (value === null) return "Unlimited";
  return `${value.toLocaleString("en-GB")} ${noun}${value === 1 ? "" : "s"}`;
}
