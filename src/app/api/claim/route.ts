import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { getSession } from "@/lib/auth/session";
import { checkRateLimit, clientIp, rateLimited } from "@/lib/security/rate-limit";
import { securityEvent } from "@/lib/security/events";

/**
 * Attach previously-run scans to the account that has just been created.
 *
 * ## The gap this closes
 *
 * Somebody runs a free scan, gets a report link, is interested, then signs up.
 * Their new dashboard is empty — the scan they just ran belongs to nobody.
 *
 * That is the single worst moment in the funnel: the user has already invested
 * an email address and a minute of waiting, and the product appears to have
 * forgotten them. Everything they did before signing up has to arrive with them.
 *
 * ## How the match is made
 *
 * By **email address**, from the `Lead` rows the scan wrote. That is the one
 * identifier the person proved they control, and it survives them closing the
 * tab, switching device, or coming back a week later.
 *
 * The obvious alternatives are worse:
 *
 * - *A cookie set at scan time.* Only works in the same browser session, which
 *   is exactly the case where the user least needs help remembering.
 * - *"Claim the most recent unowned site."* Guesses. Two people scanning on the
 *   same shared office machine would race, and the wrong one wins.
 *
 * Email matching cannot claim someone else's site, because creating a `Lead`
 * required typing an address you control.
 */

export const dynamic = "force-dynamic";

const BodySchema = z.object({
  /** Optional: the crawl the user is looking at right now. */
  crawlRunId: z.string().max(64).optional(),
});

export async function POST(request: Request) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  }

  // Claiming rewrites ownership rows, so it gets a per-IP bucket even though
  // it requires a session: a stolen session should not be an unlimited
  // ownership-rewriting machine.
  const claimLimit = await checkRateLimit({
    name: "claim:ip",
    scope: clientIp(request),
    max: 20,
    windowMs: 3_600_000,
  });
  if (!claimLimit.allowed) {
    securityEvent("rate_limited", { route: "claim", bucket: "claim:ip" }, "warn");
    return rateLimited(claimLimit.resetMs);
  }

  const userId = session.user.id;
  const email = session.user.email.trim().toLowerCase();

  // Read defensively: a missing or malformed body must not block the claim,
  // because the claim is the whole point of this endpoint.
  let body: unknown = {};
  try {
    body = await request.json();
  } catch {
    /* an empty body is fine */
  }
  const parsed = BodySchema.safeParse(body ?? {});
  const crawlRunId = parsed.success ? parsed.data.crawlRunId : undefined;

  const claimed = new Set<string>();

  // ---- 1. Scans whose lead used this email address --------------------------
  const leads = await prisma.lead.findMany({
    where: { email: { equals: email, mode: "insensitive" } },
    select: { crawlRunId: true },
  });

  const crawlIds = new Set(
    leads.map((l) => l.crawlRunId).filter((id): id is string => Boolean(id)),
  );
  if (crawlRunId) crawlIds.add(crawlRunId);

  if (crawlIds.size > 0) {
    const runs = await prisma.crawlRun.findMany({
      where: { id: { in: [...crawlIds] } },
      select: { id: true, siteId: true },
    });

    for (const run of runs) claimed.add(run.siteId);
  }

  // ---- 2. Attach each site to the account ------------------------------------
  //
  // `updateMany` behind an ownership condition rather than `update`.
  //
  // Since `Site` is no longer unique on `origin`, an *anonymous* scan creates a
  // fresh row every time, so a Lead can only ever point at a row nobody owns —
  // unless a previous claim already took it. That is now the only contested
  // case, and it means a genuine conflict: the same email scanned twice and the
  // first sign-up claimed both.
  //
  // Reusing a shared row for an unowned origin would reintroduce the old bug in a
  // worse form — two strangers scanning the same domain, and whichever signed up
  // first capturing the other's audit. See `resolveSiteForScan`.
  let attached = 0;
  let contested = 0;

  for (const siteId of claimed) {
    const result = await prisma.site.updateMany({
      where: {
        id: siteId,
        OR: [{ ownerId: null }, { ownerId: userId }],
      },
      data: { ownerId: userId },
    });
    attached += result.count;

    if (result.count === 0) {
      const existing = await prisma.site.findUnique({
        where: { id: siteId },
        select: { origin: true },
      });
      if (existing) contested += 1;
    }
  }

  // ---- 3. Link the leads to the account --------------------------------------
  //
  // So the addresses are traceable to a customer rather than floating free. The
  // `ownerId` FK is `onDelete: SetNull`, so deleting an account does not delete
  // the evidence that someone asked for a scan.
  await prisma.lead.updateMany({
    where: { email: { equals: email, mode: "insensitive" }, ownerId: null },
    data: { ownerId: userId },
  });

  return NextResponse.json({
    attached,
    contested,
    message: describe(attached, contested),
  });
}

/**
 * Say what happened, in words the UI can show verbatim.
 *
 * A bare `attached: 0` leaves the user unsure whether it worked or there was
 * nothing to find, and those are very different moments.
 *
 * The `contested` wording is the one that used to mislead. It said
 *
 *   "We found 2 scans from this email, but they belong to another account.
 *    Each account keeps its own sites."
 *
 * which described a permanent state as though it were the product's design. It
 * was not: it was the consequence of `Site.origin` being globally unique, and it
 * read as *"you cannot audit a site anyone else has audited"* — untrue, and wrong
 * for exactly the agency scenario the product is sold into.
 *
 * `Site` is now unique per `(origin, ownerId)`, so two accounts auditing the same
 * domain is ordinary and supported. The only remaining conflict is this same
 * email scanning the same site twice and signing up once, so the message now
 * describes that accurately instead of blaming the design.
 */
function describe(attached: number, contested: number): string {
  if (contested > 0) {
    const noun = contested === 1 ? "scan" : "scans";
    const verb = contested === 1 ? "was" : "were";
    return (
      `${attached + contested} ${noun} from this email ${verb} found. ` +
      `${attached} ${attached === 1 ? "is" : "are"} now in your dashboard; ` +
      `the other ${contested} ${contested === 1 ? "was" : "were"} already claimed by ` +
      `an earlier sign-up with the same address. Run the audit again to attach it here.`
    );
  }
  if (attached > 0) {
    return attached === 1
      ? "Your scan from before you signed up is now in your dashboard."
      : `Your ${attached} scans from before you signed up are now in your dashboard.`;
  }
  return "No earlier scans were found for that email address.";
}