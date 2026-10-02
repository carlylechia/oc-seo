import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import { loadAllSites } from "@/lib/site/overview";
import { getPlan } from "@/lib/pricing";
import { scoreBand } from "@/lib/audit/scoring";
import { AuditForm } from "./audit-form";
import { ClaimNotice } from "../claim-notice";

/**
 * Dashboard.
 *
 * Lives at `/app` rather than `/` so the root can be the marketing landing page.
 * The route group this sits in does not appear in the URL, so `/sites/[id]` and
 * `/audits/[id]` keep the addresses they always had.
 */

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Dashboard",
  robots: { index: false, follow: false },
};

export default async function DashboardPage() {
  // The dashboard is per-account. Rendering it to a stranger shows an empty list
  // and a form that fails on submit, which reads as a broken product rather than
  // "you are not signed in".
  if (!(await getSession())) redirect("/signin?next=/app");

  const sites = await loadAllSites();

  // Every account is currently on the trial; there is no auth yet, so this is
  // a display of what a new visitor gets rather than a real entitlement check.
  // When accounts exist this reads from the session instead.
  const plan = getPlan("trial");

  return (
    <>
      <section className="hero app-hero">
        <div className="container">
          <div className="app-hero-row">
            <div>
              <h2 className="app-hero-title">Audit a site</h2>
              <p className="muted">
                Crawl for technical issues, then connect Search Console to rank
                the fixes by traffic recovered per hour.
              </p>
            </div>
            <span className="plan-chip">
              {plan.name} · {plan.limits.sites} site
            </span>
          </div>
        </div>
      </section>

      <div className="container">
        <ClaimNotice />

        <AuditForm />

        <p className="form-hint">
          Audits respect <code className="inline">robots.txt</code> and stop at
          the page limit you choose. We do not crawl pages behind a login or from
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
                              audited{" "}
                              {site.latestCrawl.createdAt.toLocaleDateString()}
                            </div>
                          ) : null}
                        </td>
                        <td>
                          {site.latestCrawl?.score != null ? (
                            <span className={`tone-${band.tone}`}>
                              {site.latestCrawl.score}
                            </span>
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
                        <td className="mono small">
                          {site.queryRows.toLocaleString()}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        ) : (
          <section className="empty-state">
            <h3 className="section-title">No sites yet</h3>
            <p className="muted">
              Run your first audit above. It takes about a minute for a site of
              25 pages, and you do not need an account to try it.
            </p>
          </section>
        )}
      </div>
    </>
  );
}
