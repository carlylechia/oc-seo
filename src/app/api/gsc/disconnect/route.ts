import { NextResponse } from "next/server";
import { z } from "zod";
import { unlinkSite } from "@/lib/gsc/service";
import { requireApiUser } from "@/lib/auth/api-guard";
import { loadOwnedSite } from "@/lib/auth/session";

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
  // Was unauthenticated and unscoped: any caller could delete any tenant's
  // Search Console connection. Destructive, not just a read.
  const user = await requireApiUser();
  if (user instanceof NextResponse) return user;

  const body: unknown = await request.json().catch(() => null);
  const parsed = BodySchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json({ error: "siteId is required" }, { status: 400 });
  }

  const owned = await loadOwnedSite<{ id: string }>(parsed.data.siteId, { id: true });
  if (!owned) {
    return NextResponse.json({ error: "Unknown site" }, { status: 404 });
  }

  await unlinkSite(parsed.data.siteId);

  return NextResponse.json({ disconnected: true });
}