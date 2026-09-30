import Link from "next/link";
import { loadAllSites } from "@/lib/site/overview";
import { AuditForm } from "./audit-form";
import { scoreBand } from "@/lib/audit/scoring";

export const dynamic = "force-dynamic";

export default async function Home() {
  const sites = await loadAllSites();

  return (
    <>
      <section className="hero">
        <h2>Find out what is holding your rankings back</h2>
        <p>
          Crawl a site for technical issues, then connect Search Console to rank
          what to fix by expected traffic recovered per hour of work.
        </p>
      </section>

      <AuditForm />

      <p className="form-hint">
        Audits respect <code className="inline">robots.txt</code> and stop at the
        page limit you choose. We do not crawl pages behind a login or from
        private networks.
      </p>

      {sites.length > 0 ? (
        <section className="site-list">
          <h3 className="section-title">Your sites</h3>

          <div className="card table-card">
            <table className="sites">
              <thead>
                <tr>
                  <th>Site</th>
                  <th>Score</th>
                  <th>Search Console</th>
                  <th>Data rows</th>
                </tr>
              </thead>
              <tbody>
                {sites.map((site) => {
                  const band = scoreBand(site.latestCrawl?.score ?? 0);
                  return (
                    <tr key={site.id}>
                      <td>
                        <Link href={`/sites/${site.id}`} className="site-link">
                          {new URL(site.origin).hostname}
                        </Link>
                        {site.latestCrawl ? (
                          <div className="small muted">
                            audited {site.latestCrawl.createdAt.toLocaleDateString()}
                          </div>
                        ) : null}
                      </td>
                      <td>
                        {site.latestCrawl?.score != null ? (
                          <span className={`tone-${band.tone}`}>{site.latestCrawl.score}</span>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                      <td>
                        {site.gscConnected ? (
                          <span className="badge badge-good">connected</span>
                        ) : (
                          <span className="badge badge-muted">not connected</span>
                        )}
                      </td>
                      <td className="mono small">{site.queryRows.toLocaleString()}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </>
  );
}