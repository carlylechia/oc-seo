import { describe, it, expect } from "vitest";
import {
  computeTrend,
  percentChange,
  aggregateSiteSeries,
  Direction,
  MIN_DAYS_FOR_TREND,
  type DailyMetric,
} from "@/lib/intel/trend";

/** Build a flat daily series: constant metrics for `days` days. */
function series(days: number, metrics: Partial<DailyMetric> = {}): DailyMetric[] {
  return Array.from({ length: days }, (_, i) => {
    const day = String(i + 1).padStart(2, "0");
    return {
      date: `2026-01-${day}`,
      clicks: 10,
      impressions: 100,
      position: 8,
      ctr: 0.1,
      ...metrics,
    };
  });
}

describe("percentChange", () => {
  it("computes a standard change", () => {
    expect(percentChange(100, 150)).toBe(50);
    expect(percentChange(100, 50)).toBe(-50);
  });

  it("returns null for a zero baseline rather than infinity", () => {
    // Growing from 0 to 50 clicks is not infinite growth.
    expect(percentChange(0, 50)).toBeNull();
  });
});

describe("computeTrend", () => {
  it("refuses to call a direction on too little data", () => {
    const trend = computeTrend(series(5));
    expect(trend.direction).toBe(Direction.UNKNOWN);
    expect(trend.clickChangePercent).toBeNull();
    expect(trend.dataPoints).toBe(5);
    expect(trend.summary).toMatch(/Not enough history/);
  });

  it("returns FLAT when metrics do not move", () => {
    const trend = computeTrend(series(30));
    expect(trend.direction).toBe(Direction.FLAT);
    expect(trend.clickChangePercent).toBe(0);
  });

  it("detects improvement in clicks", () => {
    const days = series(30);
    // Last 14 days double.
    days.slice(-14).forEach((day) => {
      day.clicks = 20;
    });

    const trend = computeTrend(days);
    expect(trend.direction).toBe(Direction.IMPROVING);
    expect(trend.clickChangePercent).toBeCloseTo(100, 0);
    expect(trunkSafe(trend.summary)).toBe(true);
  });

  it("detects decline in clicks", () => {
    const days = series(30);
    days.slice(-14).forEach((day) => {
      day.clicks = 4;
    });

    expect(computeTrend(days).direction).toBe(Direction.DECLINING);
  });

  it("treats small movements as noise", () => {
    // A 3% wobble is not a trend. Calling it one is how a tool convinces a
    // client their unmeasured work fixed something.
    const days = series(30);
    days.slice(-14).forEach((day) => {
      day.clicks = 10.3;
    });

    expect(computeTrend(days).direction).toBe(Direction.FLAT);
  });

  it("reports falling impressions as a decline even with flat clicks", () => {
    const days = series(30);
    days.slice(-14).forEach((day) => {
      day.impressions = 50;
    });

    const trend = computeTrend(days);
    expect(trend.direction).toBe(Direction.DECLINING);
  });

  it("uses position as the tie-breaker when clicks cannot be judged", () => {
    // Zero clicks in both windows: percentChange is null, so position decides.
    const days = series(30, { clicks: 0 });
    days.slice(-14).forEach((day) => {
      day.position = 4;
    });

    const trend = computeTrend(days);
    expect(trend.clickChangePercent).toBeNull();
    expect(trend.positionChange).toBeGreaterThan(0);
    expect(trend.direction).toBe(Direction.IMPROVING);
  });

  it("compares two equal windows, not the last two days", () => {
    // A single dramatic final day must not dominate the verdict.
    const days = series(30);
    days[29]!.clicks = 1000;

    const trend = computeTrend(days);
    expect(trend.direction).not.toBe(Direction.IMPROVING);
  });

  it("sorts the series before comparing", () => {
    // Input arrives in arbitrary order; the tail must be the newest.
    const days = series(30);
    days.slice(-14).forEach((day) => {
      day.clicks = 20;
    });
    const shuffled = [...days].reverse();

    expect(computeTrend(shuffled).direction).toBe(Direction.IMPROVING);
  });

  it("handles an empty series", () => {
    const trend = computeTrend([]);
    expect(trend.direction).toBe(Direction.UNKNOWN);
    expect(trend.dataPoints).toBe(0);
  });

  it("does not divide by zero when impressions are zero", () => {
    const trend = computeTrend(series(30, { impressions: 0, clicks: 0 }));
    expect(Number.isFinite(trend.positionChange ?? 0)).toBe(true);
  });
});

describe("aggregateSiteSeries", () => {
  it("sums clicks and impressions across pages per day", () => {
    const result = aggregateSiteSeries([
      { page: "/a", date: "2026-01-01", clicks: 10, impressions: 100, position: 5, ctr: 0.1 },
      { page: "/b", date: "2026-01-01", clicks: 5, impressions: 100, position: 15, ctr: 0.05 },
    ]);

    expect(result).toHaveLength(1);
    expect(result[0]!.clicks).toBe(15);
    expect(result[0]!.impressions).toBe(200);
    // Weighted position sits between the two, not the plain mean of 10.
    expect(result[0]!.position).toBe(10);
  });

  it("sorts dates ascending", () => {
    const result = aggregateSiteSeries([
      { page: "/a", date: "2026-01-02", clicks: 1, impressions: 10, position: 5, ctr: 0.1 },
      { page: "/a", date: "2026-01-01", clicks: 1, impressions: 10, position: 5, ctr: 0.1 },
    ]);
    expect(result.map((day) => day.date)).toEqual(["2026-01-01", "2026-01-02"]);
  });

  it("returns an empty array for no input", () => {
    expect(aggregateSiteSeries([])).toEqual([]);
  });
});

describe("MIN_DAYS_FOR_TREND", () => {
  it("is set high enough to avoid noise", () => {
    expect(MIN_DAYS_FOR_TREND).toBeGreaterThanOrEqual(14);
  });
});

/** Guard: summaries must never contain NaN or Infinity. */
function trunkSafe(summary: string): boolean {
  return !/NaN|Infinity/.test(summary);
}
