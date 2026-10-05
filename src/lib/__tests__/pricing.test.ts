/**
 * Tests for the commercial model.
 *
 * These exist because the pricing page renders from `PLANS`. If a limit can be
 * edited without the page, the table and the code disagree and the marketing
 * becomes a false claim. Pinning the numbers here makes that a failing test
 * rather than a support ticket.
 */

import { describe, expect, it } from "vitest";
import { Plan as PlanEnum } from "@/generated/prisma";
import {
  DEFAULT_PLAN,
  PLANS,
  TRIAL_DAYS,
  checkAiReports,
  checkCrawlPages,
  checkSites,
  formatLimit,
  getPlan,
  trialStatus,
  type Plan,
  type PlanId,
} from "../pricing";

const plan = (id: PlanId): Plan => getPlan(id);

describe("plan catalogue", () => {
  it("offers exactly the three advertised tiers, in ascending order", () => {
    expect(PLANS.map((p) => p.id)).toEqual(["trial", "personal", "agency"]);
  });

  it("agrees with the database enum, in both directions", () => {
    // `User.plan` and `UpgradeRequest.plan` are typed as the Prisma `Plan`
    // enum, so a plan added to `PLANS` without a migration is not a soft
    // failure — every write of it is rejected by the driver, and the admin
    // console's plan menu cannot save. Pinning both directions turns that
    // into a failing test at the point of the edit.
    const enumValues = Object.values(PlanEnum);
    expect([...PLANS.map((p) => p.id)].sort()).toEqual([...enumValues].sort());
  });

  it("starts everyone on the trial", () => {
    expect(DEFAULT_PLAN).toBe("trial");
  });

  it("prices the trial at nothing and the paid tiers above each other", () => {
    expect(plan("trial").price).toBe("£0");
    // "£12" < "£29" — compared as numbers rather than strings so a future
    // price change cannot quietly invert the ordering.
    const amount = (p: Plan) => Number(p.price.replace(/[^0-9]/g, ""));
    expect(amount(plan("personal"))).toBeLessThan(amount(plan("agency")));
  });

  it("highlights exactly one plan", () => {
    expect(PLANS.filter((p) => p.highlighted)).toHaveLength(1);
    expect(plan("personal").highlighted).toBe(true);
  });

  it("gives the trial no expiry wording that conflicts with TRIAL_DAYS", () => {
    expect(plan("trial").summary).toContain(String(TRIAL_DAYS));
  });

  it("throws on an unknown id rather than returning undefined", () => {
    expect(() => getPlan("enterprise" as PlanId)).toThrow(/Unknown plan/);
  });
});

describe("limits never loosen going down a tier", () => {
  // A prospect comparing the table will spot a smaller number on a dearer
  // plan immediately, so this is a correctness property, not a style one.
  const numeric = (p: Plan, key: keyof Plan["limits"]): number => {
    const value = p.limits[key];
    if (value === null) return Number.POSITIVE_INFINITY;
    return value;
  };

  const finiteKeys = [
    "sites",
    "crawlPages",
    "syncsPerDay",
    "properties",
    "aiReportsPerMonth",
    "seats",
  ] as const;

  it.each(finiteKeys)("%s is non-decreasing across tiers", (key) => {
    // Named rather than destructured from an array: index access widens to
    // `number | undefined` under noUncheckedIndexedAccess, which buries the
    // real assertion behind a type error.
    const trial = numeric(plan("trial"), key);
    const personal = numeric(plan("personal"), key);
    const agency = numeric(plan("agency"), key);
    expect(personal).toBeGreaterThanOrEqual(trial);
    expect(agency).toBeGreaterThanOrEqual(personal);
  });
});

describe("checkAiReports", () => {
  it("allows reports under an unlimited plan however many are used", () => {
    expect(checkAiReports(plan("agency"), 10_000).allowed).toBe(true);
  });

  it("allows usage below the limit", () => {
    expect(checkAiReports(plan("personal"), 29).allowed).toBe(true);
  });

  it("refuses usage at the limit, not above it", () => {
    // Off-by-one here would silently charge a customer for the last report
    // they are entitled to, so the boundary is pinned explicitly.
    expect(checkAiReports(plan("personal"), 30).allowed).toBe(false);
  });

  it("always explains a refusal, so the caller can render it", () => {
    const result = checkAiReports(plan("personal"), 30);
    expect(result.reason).toBeTruthy();
    expect(result.reason).toContain("30");
  });

  it("gives a trial-specific message rather than a generic one", () => {
    expect(checkAiReports(plan("trial"), 2).reason).toMatch(/trial/i);
  });
});

describe("checkCrawlPages", () => {
  it("allows a request exactly at the plan limit", () => {
    expect(checkCrawlPages(plan("personal"), 500).allowed).toBe(true);
  });

  it("refuses above it and quotes both numbers", () => {
    const result = checkCrawlPages(plan("personal"), 501);
    expect(result.allowed).toBe(false);
    expect(result.reason).toContain("500");
    expect(result.reason).toContain("501");
  });

  it("caps crawl pages on every tier, including Agency", () => {
    // Agency is unlimited in *sites*, not in pages per crawl. A crawl is real
    // compute against a third party's server, so no tier is uncapped. If a
    // future tier genuinely is, this test should be deleted deliberately rather
    // than quietly adjusted.
    expect(checkCrawlPages(plan("agency"), 2001).allowed).toBe(false);
    expect(checkCrawlPages(plan("agency"), 2000).allowed).toBe(true);
  });
});

describe("checkSites", () => {
  it("allows adding while under the limit", () => {
    expect(checkSites(plan("personal"), 2).allowed).toBe(true);
  });

  it("refuses the addition that would exceed it", () => {
    expect(checkSites(plan("personal"), 3).allowed).toBe(false);
  });

  it("uses the singular for a one-site allowance", () => {
    // "1 sites" on the pricing page would be an obvious copy error.
    expect(checkSites(plan("trial"), 1).reason).toContain("1 site.");
  });

  it("does not cap the unlimited tier", () => {
    expect(checkSites(plan("agency"), 500).allowed).toBe(true);
  });
});

describe("formatLimit", () => {
  it("says Unlimited rather than showing an empty cell", () => {
    expect(formatLimit(null, "site")).toBe("Unlimited");
  });

  it("pluralises by value", () => {
    expect(formatLimit(1, "site")).toBe("1 site");
    expect(formatLimit(3, "site")).toBe("3 sites");
  });

  it("groups thousands", () => {
    expect(formatLimit(2000, "page")).toBe("2,000 pages");
  });
});

describe("trialStatus", () => {
  const createdAt = new Date("2026-09-01T10:00:00Z");
  const at = (iso: string) => new Date(iso);

  it("counts full days left", () => {
    const status = trialStatus({
      planId: "trial",
      trialEndsAt: new Date("2026-09-15T10:00:00Z"),
      createdAt,
      now: at("2026-09-06T10:00:01Z"),
    });
    expect(status.state).toBe("active");
    expect(status.daysLeft).toBe(8);
  });

  it("says ends-today when under a day remains, not 1 day left", () => {
    const status = trialStatus({
      planId: "trial",
      trialEndsAt: new Date("2026-09-15T10:00:00Z"),
      createdAt,
      now: at("2026-09-15T09:00:00Z"),
    });
    expect(status.state).toBe("ends-today");
  });

  it("says expired once the date has passed", () => {
    const status = trialStatus({
      planId: "trial",
      trialEndsAt: new Date("2026-09-15T10:00:00Z"),
      createdAt,
      now: at("2026-09-20T10:00:00Z"),
    });
    expect(status.state).toBe("expired");
  });

  it("falls back to account creation plus TRIAL_DAYS when no date was stored", () => {
    const status = trialStatus({
      planId: "trial",
      trialEndsAt: null,
      createdAt,
      now: at("2026-09-05T10:00:00Z"),
    });
    expect(status.state).toBe("active");
    expect(status.daysLeft).toBe(10);
    expect(status.expiry?.toISOString()).toBe("2026-09-15T10:00:00.000Z");
  });

  it("reports no expiry on paid plans, because none is stored", () => {
    for (const planId of ["personal", "agency"] as const) {
      const status = trialStatus({ planId, trialEndsAt: null, createdAt });
      expect(status.state).toBe("not-trial");
      expect(status.daysLeft).toBeNull();
      expect(status.expiry).toBeNull();
    }
  });
});
