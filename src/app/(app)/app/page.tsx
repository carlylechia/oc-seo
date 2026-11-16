import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getAccountSummary, getSession } from "@/lib/auth/session";
import { loadAllSites } from "@/lib/site/overview";
import { scoreBand } from "@/lib/audit/scoring";
import { AuditForm } from "./audit-form";
import { RemoveSiteButton } from "@/components/remove-site-button";
import { RerunAuditButton } from "@/components/rerun-audit-button";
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

  // The plan comes from the account row, not a constant: the operator assigns
  // plans by editing the database until checkout exists, and the dashboard
  // must show what is actually in force. See `scripts/set-plan.ts`.
  const account = await getAccountSummary();
  const plan = account?.plan;
  if (!plan) redirect("/signin?next=/app");

  // First name only. The dashboard greets a person, it does not recite a
  // legal identity — and a full name in a heading is one more thing readable
  // over a shoulder.
  const firstName = account.name.split(" ")[0];

  const trial = account.trial;
  const expiryText =
    trial.state === "active"
      ? `${trial.daysLeft} day${trial.daysLeft === 1 ? "" : "s"} left`
      : trial.state === "ends-today"
        ? "ends today"
        : trial.state === "expired"
          ? "expired"
          : null;

  return (
    <>
      <section className="hero app-hero">
        <div className="container">
          <div className="app-hero-row">
            <div>
              <p className="app-hero-eyebrow">Welcome back, {firstName}</p>
              <h2 className="app-hero-title">Audit a site</h2>
              <p className="muted">
                Crawl for technical issues, then connect Search Console to rank
                the fixes by traffic recovered per hour.
              </p>
            </div>
            <div className="app-hero-plan">
              <span className="plan-chip">
                {plan.name}
                {expiryText ? ` · ${expiryText}` : ` · ${plan.limits.sites ?? "unlimited"} sites`}
              </span>
              {account.planId !== "agency" ? (
                <Link href="/pricing" className="upgrade-link">
                  {trial.state === "expired" ? "Choose a plan" : "Compare plans"}
                </Link>
              ) : null}
            </div>
          </div>
          {trial.state === "expired" ? (
            <p className="alert is-warn">
              Your trial ended on{" "}
              {trial.expiry?.toLocaleDateString("en-GB", {
                day: "numeric",
                month: "long",
                year: "numeric",
              })}
              . <Link href="/pricing">Choose a plan</Link> to keep going.
            </p>
          ) : null}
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
                    <th><span className="visually-hidden">Actions</span></th>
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
                        <td style={{ textAlign: "right" }}>
                          <div className="row-actions">
                            <RerunAuditButton
                              siteId={site.id}
                              className="button button-ghost button-sm"
                            />
                            <RemoveSiteButton
                              siteId={site.id}
                              origin={new URL(site.origin).hostname}
                            />
                          </div>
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
