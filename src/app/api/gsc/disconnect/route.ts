import { NextResponse } from "next/server";
import { z } from "zod";
import { unlinkSite } from "@/lib/gsc/service";

export const dynamic = "force-dynamic";

const BodySchema = z.object({ siteId: z.string().min(1) });

/**
 * Remove a Search Console connection.
 *
 * Deletes the property link and every stored performance row for that site.
 * The Google account itself is kept, so the remaining properties it reaches
 * are untouched — an agency unlinking one client must not lose the others.
 */
export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null);
  const parsed = BodySchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json({ error: "siteId is required" }, { status: 400 });
  }

  await unlinkSite(parsed.data.siteId);

  return NextResponse.json({ disconnected: true });
}