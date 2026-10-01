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

    // Split the "That account can only see: …" clause out so the list of
    // properties renders as a list rather than buried in a paragraph. The
    // lookahead keeps the following "Check that…" sentence intact — consuming
    // it left a broken sentence starting with a lowercase "that".
    const propertyListMatch = /That account can only see: (.+?)\.\s*(?=Check)/s.exec(error);
    const properties = propertyListMatch?.[1]
      ?.split(/,\s*/)
      .map((entry) => entry.trim())
      .filter(Boolean) ?? [];
    const headline = propertyListMatch
      ? error.replace(propertyListMatch[0], "").trim()
      : error;

    return (
      <div className="card">
        <h2 className="tone-bad">Could not connect Search Console</h2>
        <p className="muted">{headline}</p>

        {properties.length > 0 ? (
          <div className="property-list">
            <span className="queries-label">That account can see</span>
            <ul>
              {properties.map((property) => (
                <li key={property}>
                  <code className="inline">{property}</code>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {isPermission ? (
          <p className="small muted">
            This is an access problem, not a fault in the tool. The most common
            cause is connecting the wrong Google account — if you have more than
            one, pick the one that owns the domain. Otherwise check that the
            property is added to that account at
            search.google.com/search-console.
          </p>
        ) : (
          <p className="small muted">
            If this keeps happening, check that the redirect URI in the Google Cloud
            console matches this app&apos;s{" "}
            <code className="inline">GOOGLE_REDIRECT_URI</code> exactly.
          </p>
        )}

        <p>
          <Link href={siteId ? `/sites/${siteId}` : "/app"} className="button button-sm">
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
        <Link href={siteId ? `/sites/${siteId}` : "/app"} className="button button-sm">
          {siteId ? "View opportunities" : "Back to sites"}
        </Link>
      </p>
    </div>
  );
}