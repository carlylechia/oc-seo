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
    const message = error instanceof Error ? error.message : "Audit failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}