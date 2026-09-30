import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { buildAuthUrl, readConfig } from "@/lib/gsc/oauth";
import { createOAuthState } from "@/lib/gsc/oauth-state";

export const dynamic = "force-dynamic";

/**
 * Connection status for a site, plus the URL to start the handshake.
 *
 * Deliberately does not try to list properties from an ambient Google session.
 * That requires the browser-side GIS library and an exchange this app does not
 * implement yet. Rather than stub it, we hand back a connect URL: Google
 * itself shows the property picker during consent, which is one less moving
 * part and cannot show a property the user cannot read.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const siteId = url.searchParams.get("siteId");

  if (!siteId) {
    return NextResponse.json({ error: "siteId is required" }, { status: 400 });
  }

  const site = await prisma.site.findUnique({ where: { id: siteId } });
  if (!site) {
    return NextResponse.json({ error: "Unknown site" }, { status: 404 });
  }

  const connection = await prisma.gscConnection.findUnique({
    where: { siteId },
    select: {
      propertyUrl: true,
      accountEmail: true,
      lastSyncAt: true,
      lastError: true,
    },
  });

  if (connection) {
    const rows = await prisma.queryPerformance.count({ where: { siteId } });
    return NextResponse.json({
      connected: true,
      propertyUrl: connection.propertyUrl,
      accountEmail: connection.accountEmail,
      lastSyncAt: connection.lastSyncAt,
      lastError: connection.lastError,
      rows,
    });
  }

  let authUrl: string;
  try {
    const config = readConfig();
    const state = await createOAuthState(site.id);
    authUrl = buildAuthUrl(config, state);
  } catch (error) {
    return NextResponse.json(
      {
        connected: false,
        error:
          error instanceof Error
            ? error.message
            : "Google OAuth is not configured.",
      },
      { status: 500 },
    );
  }

  return NextResponse.json({
    connected: false,
    origin: site.origin,
    authUrl,
  });
}