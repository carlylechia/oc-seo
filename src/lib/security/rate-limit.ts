import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { prisma } from "@/lib/db";

/**
 * Fixed-window rate limiting backed by Postgres.
 *
 * ## Why the database
 *
 * This app runs serverless, where each invocation may be a fresh process. An
 * in-memory Map limits one process, which on Vercel means roughly nothing —
 * ten concurrent instances each allow the full quota. Postgres is the shared
 * store the project already has, and a counter row (`RateLimit`) is the
 * cheapest thing in it. The increment is a single
 * `INSERT ... ON CONFLICT DO UPDATE`, atomic under concurrency, so two
 * simultaneous requests cannot both slip under the cap.
 *
 * ## What the keys contain
 *
 * `name:scope:windowStartMs`. Scope is a user id, an IP, or a SHA-256 hash
 * of a normalised email — never the address itself, so the table is not a
 * list of who asked for what.
 *
 * ## What this is not
 *
 * Volumetric DDoS protection. No application code survives a real flood;
 * that belongs to the edge (see `docs/PRODUCTION-SECURITY.md` for the
 * Vercel Firewall rules). This stops the expensive single-actor abuse the
 * edge cannot see: credential stuffing, scan spam, AI spend, email bombing.
 */

export interface RateLimitRule {
  /** Stable bucket name, e.g. "leads:ip". Part of the key. */
  name: string;
  /** Who is being limited: user id, IP, or email hash. */
  scope: string;
  /** Requests allowed per window. */
  max: number;
  /** Window length in milliseconds. */
  windowMs: number;
}

export interface RateLimitResult {
  allowed: boolean;
  /** Requests left in this window (0 when denied). */
  remaining: number;
  /** Milliseconds until the window resets. */
  resetMs: number;
}

/** Start of the window containing `now`, as epoch milliseconds. */
export function windowStartMs(nowMs: number, windowMs: number): number {
  return Math.floor(nowMs / windowMs) * windowMs;
}

/** Storage key. Window start is embedded so a new window is a new row. */
export function rateLimitKey(
  name: string,
  scope: string,
  windowStart: number,
): string {
  return `${name}:${scope}:${windowStart}`;
}

/** Scope for an email address without storing the address. */
export function emailScope(email: string): string {
  return createHash("sha256").update(email.trim().toLowerCase()).digest("hex");
}

export async function checkRateLimit(
  rule: RateLimitRule,
  nowMs: number = Date.now(),
): Promise<RateLimitResult> {
  const start = windowStartMs(nowMs, rule.windowMs);
  const key = rateLimitKey(rule.name, rule.scope, start);
  const expiresAt = new Date(start + rule.windowMs);

  // Atomic increment-or-create. Two concurrent requests serialise on the
  // row lock inside the upsert; the returned count is the true total.
  const rows = (await prisma.$queryRaw<
    Array<{ count: number }>
  >`INSERT INTO "RateLimit" ("key", "count", "expiresAt")
    VALUES (${key}, 1, ${expiresAt})
    ON CONFLICT ("key") DO UPDATE SET "count" = "RateLimit"."count" + 1
    RETURNING "count"`) as Array<{ count: number }>;

  // Stale windows accumulate one row per bucket per window. Reaping on a
  // coin flip keeps the table small without paying a delete on every
  // request; a missed reap only ever leaves dead rows, never live ones.
  if (Math.random() < 0.02) {
    void reapRateLimits().catch(() => {});
  }

  const count = rows[0]?.count ?? rule.max + 1;
  const allowed = count <= rule.max;
  return {
    allowed,
    remaining: Math.max(0, rule.max - count),
    resetMs: Math.max(0, start + rule.windowMs - nowMs),
  };
}

/** Delete expired windows. Called opportunistically, never on the hot path. */
export async function reapRateLimits(now: Date = new Date()): Promise<number> {
  const { count } = await prisma.rateLimit.deleteMany({
    where: { expiresAt: { lt: now } },
  });
  return count;
}

/**
 * better-auth's rate-limit backend.
 *
 * Better Auth ships real per-IP throttling (3 sign-ins per 10s, 3 resets per
 * minute by default) on top of a memory store — correct rules, useless
 * storage on serverless. Pointing `customStorage` here keeps their rules and
 * swaps the backend for the table above, so auth endpoints get the same
 * shared enforcement as everything else instead of a second system.
 */
export const betterAuthRateLimitStorage = {
  async consume(key: string, rule: { window: number; max: number }) {
    const result = await checkRateLimit(
      {
        name: "better-auth",
        scope: key,
        max: rule.max,
        windowMs: rule.window * 1000,
      },
      Date.now(),
    );
    return {
      allowed: result.allowed,
      retryAfter: result.allowed ? null : Math.ceil(result.resetMs / 1000),
    };
  },
};

/** Best-effort client IP. First entry of X-Forwarded-For, shape-checked. */
export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  const first = forwarded?.split(",")[0]?.trim() ?? "";
  // IPv4 dotted quad or bracketed/bare IPv6. Anything else is a header the
  // caller controls, and an attacker-controlled key is a partition attack:
  // unlimited buckets by sending unlimited garbage. Fall back to one shared
  // bucket instead, which fails closed toward limiting.
  if (/^(\d{1,3}\.){3}\d{1,3}$/.test(first)) return first;
  if (/^[0-9a-fA-F:]+$/.test(first) && first.includes(":")) {
    return first.replace(/^\[|\]$/g, "").toLowerCase().slice(0, 45);
  }
  return "unknown";
}

/**
 * 429 with safe retry guidance. No limit values leak: the body says when to
 * retry, never what the quota is — quotas are reconnaissance.
 */
export function rateLimited(resetMs: number): NextResponse {
  const retryAfter = Math.max(1, Math.ceil(resetMs / 1000));
  return NextResponse.json(
    { error: "Too many requests. Please wait a moment and try again." },
    {
      status: 429,
      headers: { "Retry-After": String(retryAfter) },
    },
  );
}
