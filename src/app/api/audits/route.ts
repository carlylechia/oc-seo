import { NextResponse } from "next/server";
import { z } from "zod";
import { AuditRequestSchema } from "@/lib/audit/input";
import { runAndSaveAudit } from "@/lib/audit/service";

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
    return NextResponse.json({ crawlRunId, siteId, origin }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Audit failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}