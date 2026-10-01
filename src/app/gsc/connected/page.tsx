import Link from "next/link";

export const dynamic = "force-dynamic";

/**
 * Landing page after the Google OAuth redirect.
 *
 * A real destination rather than a dead end: on success it links straight to
 * the workspace, on failure it explains what to try next.
 */
export default async function GscConnected({
  searchParams,
}: {
  searchParams: Promise<{
    error?: string;
    siteId?: string;
    sync?: string;
    status?: string;
  }>;
}) {
  const params = await searchParams;
  const { error, siteId, sync, status } = params;

  if (error) {
    // `status` rides in the query string because the redirect itself has to
    // use a valid redirect code (303).
    const isPermission = status === "403" || status === "409";

    return (
      <div className="card">
        <h2 className="tone-bad">Could not connect Search Console</h2>
        <p className="muted">{error}</p>

        {isPermission ? (
          <p className="small muted">
            This is an access problem rather than a fault in the tool. Usually the
            Google account you connected is not an owner or full user on that
            property, or the property has not been added to it yet.
          </p>
        ) : (
          <p className="small muted">
            If this keeps happening, check that the redirect URI in the Google Cloud
            console matches this app&apos;s{" "}
            <code className="inline">GOOGLE_REDIRECT_URI</code> exactly.
          </p>
        )}

        <p>
          <Link href={siteId ? `/sites/${siteId}` : "/"} className="button button-sm">
            {siteId ? "Back to site" : "Back to sites"}
          </Link>
        </p>
      </div>
    );
  }

  return (
    <div className="card">
      <h2 className="tone-good">Search Console connected</h2>

      {sync === "failed" ? (
        <p className="muted">
          The connection works, but the first data pull did not complete. Use
          &ldquo;Sync now&rdquo; on the site page to try again.
        </p>
      ) : (
        <p className="muted">
          Performance data has been imported. Opportunities are ranked below on the
          site page.
        </p>
      )}

      <p>
        <Link href={siteId ? `/sites/${siteId}` : "/"} className="button button-sm">
          {siteId ? "View opportunities" : "Back to sites"}
        </Link>
      </p>
    </div>
  );
}