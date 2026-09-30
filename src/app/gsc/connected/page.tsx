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
  searchParams: Promise<{ error?: string; siteId?: string; sync?: string }>;
}) {
  const params = await searchParams;
  const { error, siteId, sync } = params;

  if (error) {
    return (
      <div className="card">
        <h2 className="tone-bad">Could not connect Search Console</h2>
        <p className="muted">{error}</p>
        <p className="small muted">
          Common causes: the Google account is not an owner or full user on the
          property, or the redirect URI in the Google Cloud console does not
          match this app&apos;s configuration.
        </p>
        <p>
          <Link href="/" className="button button-sm">
            Back to sites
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