import { NextResponse } from "next/server";
import { z } from "zod";
import { AuditRequestSchema, DEFAULT_AUDIT_PAGE_LIMIT } from "@/lib/audit/input";
import { toOrigin } from "@/lib/audit/url";
import { runAndSaveAudit } from "@/lib/audit/service";
import { getSession, getAccountSummary } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { checkRateLimit, clientIp, rateLimited } from "@/lib/security/rate-limit";
import { securityEvent } from "@/lib/security/events";
import { checkCrawlPages, checkSites } from "@/lib/pricing";
import { toSafeErrorMessage } from "@/lib/security/errors";
import { planRefused, trialExpiredResponse } from "@/lib/security/plan-gate";

/**
 * Audits are long-running, so this route must never be cached.
 */
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const BodySchema = z
  .object({
    url: z.string().min(1).max(2048).optional(),
    /**
     * Rerun an existing site by id. The origin is read from the database, so
     * the client can neither retype it wrong nor point a rerun at a different
     * domain than the one the button belonged to.
     */
    siteId: z.string().min(1).max(64).optional(),
    maxPages: z.coerce.number().int().min(1).max(500).optional(),
  })
  .refine((value) => Boolean(value.url ?? value.siteId), {
    message: "Provide a website address or a site to rerun",
  });

export async function POST(request: Request) {
  // Authenticated. This route creates a `Site`, and an unauthenticated caller
  // creating rows is how the database filled up with other people's sites.
  const session = await getSession();
  if (!session) {
    return NextResponse.json(
      { error: "Sign in to run an audit." },
      { status: 401 },
    );
  }

  // A crawl is minutes of server work against someone else's infrastructure.
  // Authenticated does not mean unlimited: per-user and per-IP buckets share
  // the enforcement so one account cannot spend the crawl budget.
  const auditLimit = await checkRateLimit({
    name: "audits:user",
    scope: session.user.id,
    max: 30,
    windowMs: 3_600_000,
  });
  if (!auditLimit.allowed) {
    securityEvent("rate_limited", { route: "audits", bucket: "audits:user" }, "warn");
    return rateLimited(auditLimit.resetMs);
  }
  const auditIpLimit = await checkRateLimit({
    name: "audits:ip",
    scope: clientIp(request),
    max: 60,
    windowMs: 3_600_000,
  });
  if (!auditIpLimit.allowed) {
    securityEvent("rate_limited", { route: "audits", bucket: "audits:ip" }, "warn");
    return rateLimited(auditIpLimit.resetMs);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON" }, { status: 400 });
  }

  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid request",
        details: parsed.error.flatten().fieldErrors,
      },
      { status: 400 },
    );
  }

  // A rerun arrives as a site id from the site page or the all-sites table.
  // Resolve its stored origin here rather than accepting a URL from the client:
  // the id is ownership-checked, and the crawl is guaranteed to target the site
  // the button was attached to.
  let targetUrl = parsed.data.url ?? "";
  // The remembered budget for a rerun. A caller that sends only a site id gets
  // the same page count the site was last audited with, not a fallback constant.
  let storedPageLimit: number | null = null;
  if (parsed.data.siteId) {
    const site = await prisma.site.findFirst({
      where: { id: parsed.data.siteId, ownerId: session.user.id },
      select: { origin: true, pageLimit: true },
    });
    if (!site) {
      return NextResponse.json({ error: "That site was not found." }, { status: 404 });
    }
    targetUrl = site.origin;
    storedPageLimit = site.pageLimit;
  }

  const requestedPages =
    parsed.data.maxPages ?? storedPageLimit ?? DEFAULT_AUDIT_PAGE_LIMIT;

  // Reuse the shared validation so the API and the crawler agree on what is
  // an acceptable target, including the SSRF guards.
  const validated = AuditRequestSchema.safeParse({
    url: targetUrl,
    maxPages: requestedPages,
  });

  if (!validated.success) {
    const first = validated.error.issues[0];
    return NextResponse.json(
      { error: first?.message ?? "That URL cannot be audited" },
      { status: 400 },
    );
  }

  // Plan enforcement, before a single page is fetched. The limits on the
  // pricing page are real: site count, crawl size, and a live trial.
  const account = await getAccountSummary();
  if (!account) {
    return NextResponse.json({ error: "Sign in to run an audit." }, { status: 401 });
  }
  if (account.trial.state === "expired") {
    securityEvent("plan_denied", { route: "audits", reason: "trial-expired" });
    return trialExpiredResponse(account.trial.expiry);
  }

  // A site the account already owns is a rerun, not a new site. Charging the
  // allowance for it would make "rerun" fail exactly when someone at their
  // limit most wants to check whether their fixes worked. Only a genuinely new
  // origin is counted.
  const targetOrigin = toOrigin(validated.data.url);
  const existingSite = targetOrigin
    ? await prisma.site.findFirst({
        where: { origin: targetOrigin, ownerId: account.id },
        select: { id: true },
      })
    : null;

  if (!existingSite) {
    const owned = await prisma.site.count({ where: { ownerId: account.id } });
    const sitesCheck = checkSites(account.plan, owned);
    if (!sitesCheck.allowed) {
      securityEvent("plan_denied", { route: "audits", reason: "site-limit" });
      return planRefused(sitesCheck.reason ?? "Site limit reached.");
    }
  }
  const pagesCheck = checkCrawlPages(account.plan, validated.data.maxPages);
  if (!pagesCheck.allowed) {
    securityEvent("plan_denied", { route: "audits", reason: "crawl-pages" });
    return planRefused(pagesCheck.reason ?? "Crawl page limit reached.");
  }

  try {
    // The site is created already owned by this caller, so there is no
    // claim-after-the-fact step and nothing to collide with.
    //
    // This whole block used to exist because `Site.origin` was globally unique:
    // the audit created a bare row and then tried to attach it, and if another
    // account already had that domain the request was refused with 409
    // *"That site is already registered to another account"*. Two agencies
    // auditing one client's domain is ordinary work, so refusing it was wrong.
    // See `resolveSiteForScan` — each account now gets its own row.
    const { crawlRunId, siteId, origin } = await runAndSaveAudit(
      validated.data,
      session.user.id,
    );

    return NextResponse.json({ crawlRunId, siteId, origin }, { status: 201 });
  } catch (error) {
    console.error("Audit failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: toSafeErrorMessage(error, "Audit failed") }, { status: 500 });
  }
}