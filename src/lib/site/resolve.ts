import { prisma } from "@/lib/db";
import { Prisma } from "@/generated/prisma";

/**
 * Find or create the `Site` row for one account's view of one origin.
 *
 * ## Why this exists: many accounts may scan the same website
 *
 * `Site.origin` used to be globally unique. That meant one row per domain on the
 * whole platform, so if a second agency audited `acme.com` — a domain the first
 * agency had already claimed — the request collided with someone else's row
 * instead of producing an independent audit.
 *
 * The old workaround was to refuse: *"we found 2 scans from this email, but they
 * belong to another account."* That is wrong for a tool sold to agencies. Two
 * agencies auditing the same client's site is routine — that is often the entire
 * reason to buy a second opinion — and telling one of them they may not look at
 * a website they were explicitly asked to audit is a non-starter.
 *
 * Worse, the refusal was **wrong about the risk**. Refusing implied we were
 * protecting something by keeping them apart. What we are actually protecting is
 * each account's Search Console data and audit history, because that is a
 * agency's clients' confidential commercial information. Two accounts seeing the
 * same *crawl output* is not a confidentiality problem — it is the same public
 * web page. What must never cross is account A's tokens, consent, or history.
 *
 * So each account gets **its own `Site` row** for the same origin, with its own
 * crawls, findings, Search Console link and AI consent. Nothing is shared.
 *
 * ## The anonymous case, and why it always creates
 *
 * An unowned scan (`ownerId === null`) **always creates a new row**, even for an
 * origin that has been scanned before.
 *
 * The tempting alternative is to reuse the newest unowned row. It is wrong: two
 * different people scanning `example.com` would land on the same row, both
 * `Lead` rows would point at it, and whichever of them signed up first would
 * capture it — leaving the second person to be told their scan "belongs to
 * another account". Reusing an unowned row makes ownership a race between
 * strangers. A fresh row per anonymous scan is one extra row and no ambiguity.
 *
 * A signed-in user, by contrast, reuses their own row, which is what makes crawl
 * history and trends comparable across runs.
 */
export async function resolveSiteForScan(
  origin: string,
  ownerId: string | null,
): Promise<{ id: string; origin: string }> {
  const name = new URL(origin).hostname;

  // Anonymous: always a new row. See the note above.
  if (ownerId === null) {
    const created = await prisma.site.create({ data: { origin, name } });
    return { id: created.id, origin: created.origin };
  }

  const existing = await prisma.site.findFirst({
    where: { origin, ownerId },
    select: { id: true, origin: true },
  });
  if (existing) return existing;

  try {
    const created = await prisma.site.create({ data: { origin, name, ownerId } });
    return { id: created.id, origin: created.origin };
  } catch (error) {
    // Two audits for the same origin from the same account, submitted at the same
    // moment — e.g. a double-clicked button, or a retry after a timeout. The
    // composite unique constraint turns the loser into a duplicate-key error, and
    // the row that won is exactly the row we wanted. Treat that as success
    // rather than surfacing a 500 for what is a successful outcome.
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      const raced = await prisma.site.findFirst({
        where: { origin, ownerId },
        select: { id: true, origin: true },
      });
      if (raced) return raced;
    }
    throw error;
  }
}