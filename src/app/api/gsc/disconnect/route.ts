import { NextResponse } from "next/server";
import { z } from "zod";
import { disconnectSite } from "@/lib/gsc/service";

export const dynamic = "force-dynamic";

const BodySchema = z.object({ siteId: z.string().min(1) });

/**
 * Remove a Search Console connection.
 *
 * Deletes the encrypted refresh token and every stored performance row. There
 * is no "soft delete" on purpose: keeping a client's search data after they
 * disconnect is not something to leave to a background job.
 */
export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null);
  const parsed = BodySchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json({ error: "siteId is required" }, { status: 400 });
  }

  await disconnectSite(parsed.data.siteId);

  return NextResponse.json({ disconnected: true });
}