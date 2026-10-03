import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { prisma } from "@/lib/db";
import { buildAuthUrl, readConfig } from "@/lib/gsc/oauth";
import { createOAuthState } from "@/lib/gsc/oauth-state";
import { toSafeErrorMessage } from "@/lib/security/errors";
import { requireApiUser } from "@/lib/auth/api-guard";
import { loadOwnedSite } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

/**
 * Begin the Search Console handshake.
 *
 * Requires the site to already exist locally, because the callback needs a
 * siteId to attach the token to. The site comes from having run an audit.
 */
export async function GET(request: Request) {
  // Was unauthenticated and unscoped: anyone could start an OAuth handshake for
  // any site id on the platform.
  const user = await requireApiUser();
  if (user instanceof NextResponse) return user;

  const url = new URL(request.url);
  const siteId = url.searchParams.get("siteId");

  if (!siteId) {
    return NextResponse.json({ error: "siteId is required" }, { status: 400 });
  }

  const site = await loadOwnedSite<{ id: string }>(siteId, { id: true });
  if (!site) {
    return NextResponse.json(
      { error: "Unknown site. Run an audit first so the site exists." },
      { status: 404 },
    );
  }

  let config;
  try {
    config = readConfig();
  } catch (error) {
    console.error("GSC connect failed:", error instanceof Error ? error.message : error);
    return NextResponse.json(
      { error: toSafeErrorMessage(error, "OAuth is not configured.") },
      { status: 500 },
    );
  }

  const state = await createOAuthState(site.id);
  const target = url.searchParams.get("returnTo");

  // Preserve the page the user came from so we can send them back to it.
  if (target) {
    const store = await cookies();
    store.set("gsc_return_to", target, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 600,
    });
  }

  return NextResponse.redirect(buildAuthUrl(config, state));
}

export function POST() {
  return NextResponse.json(
    { error: "Start the connection with GET." },
    { status: 405 },
  );
}