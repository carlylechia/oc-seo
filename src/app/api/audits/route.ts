import { NextResponse } from "next/server";
import { z } from "zod";
import { AuditRequestSchema } from "@/lib/audit/input";
import { runAndSaveAudit } from "@/lib/audit/service";
import { getSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db";

/**
 * Audits are long-running, so this route must never be cached.
 */
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const BodySchema = z.object({
  url: z.string().min(1).max(2048),
  maxPages: z.coerce.number().int().min(1).max(200).optional(),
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

  // Reuse the shared validation so the API and the crawler agree on what is
  // an acceptable target, including the SSRF guards.
  const validated = AuditRequestSchema.safeParse({
    url: parsed.data.url,
    maxPages: parsed.data.maxPages ?? 25,
  });

  if (!validated.success) {
    const first = validated.error.issues[0];
    return NextResponse.json(
      { error: first?.message ?? "That URL cannot be audited" },
      { status: 400 },
    );
  }

  try {
    const { crawlRunId, siteId, origin } = await runAndSaveAudit(validated.data);

    // Attach the site to the caller. A site created by an anonymous request
    // would be unowned and visible only to the operator, so the user who asked
    // for the audit could never see the result.
    //
    // `updateMany` with both conditions rather than `update`, so a site that
    // already belongs to someone else is left alone. `Site.origin` is globally
    // unique, so two users auditing the same domain share one row — this is
    // where that collision surfaces, and overwriting the owner would hand one
    // customer another's audit history.
    const claimed = await prisma.site.updateMany({
      where: { id: siteId, OR: [{ ownerId: null }, { ownerId: session.user.id }] },
      data: { ownerId: session.user.id },
    });

    if (claimed.count === 0) {
      const existing = await prisma.site.findUnique({
        where: { id: siteId },
        select: { ownerId: true },
      });
      if (existing?.ownerId && existing.ownerId !== session.user.id) {
        return NextResponse.json(
          {
            error:
              "That site is already registered to another account. Each account " +
              "audits its own sites.",
          },
          { status: 409 },
        );
      }
    }

    return NextResponse.json({ crawlRunId, siteId, origin }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Audit failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}