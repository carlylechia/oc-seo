import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getSession, isOperator } from "@/lib/auth/session";
import { securityEvent } from "@/lib/security/events";
import { toSafeErrorMessage } from "@/lib/security/errors";

/**
 * Delete a site from the workspace.
 *
 * The site and everything hanging off it falls with it (crawls, pages,
 * issues, property links, performance rows, snapshots, competitors, reports):
 * `onDelete: Cascade` on the relation makes that explicit rather than a
 * cleanup job that can forget one table. This matches the privacy policy —
 * deleting a site deletes its audit data and its stored connection — and it
 * is scoped by ownership in the WHERE, so one account can only ever remove
 * its own, and a guessable id never widens that (operators excepted, which
 * is the point of the role).
 */
export const dynamic = "force-dynamic";

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ siteId: string }> },
) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  }

  const { siteId } = await context.params;

  try {
    const owned = await prisma.site.findFirst({
      where: (await isOperator()) ? { id: siteId } : { id: siteId, ownerId: session.user.id },
      select: { id: true, origin: true },
    });
    if (!owned) {
      return NextResponse.json({ error: "Unknown site" }, { status: 404 });
    }

    await prisma.site.delete({ where: { id: owned.id } });
    securityEvent("site_deleted", { siteId: owned.id, origin: owned.origin }, "warn");
    return NextResponse.json({ ok: true }, { status: 200 });
  } catch (error) {
    console.error("Delete site failed:", error instanceof Error ? error.message : error);
    return NextResponse.json(
      { error: toSafeErrorMessage(error, "Could not remove that site") },
      { status: 500 },
    );
  }
}
