import type { Metadata } from "next";
import { requireAdminUser } from "@/lib/auth/admin-guard";
import { prisma } from "@/lib/db";

/**
 * Every site on the platform: which tenant owns what, the latest score, and
 * when the last crawl ran.
 *
 * The tenancy filter is gone here, deliberately — this is the operator view and
 * the whole reason the screen exists. What it is *not* is an operator's
 * ability to act on another tenant's site: deletion stays behind the separate
 * `isOperator` flag, so an admin can see that a customer's crawl is failing and
 * cannot quietly delete their data from this screen.
 *
 * Sites are rarer than accounts, so two hundred rows is a stated cap rather than
 * a silent one. When it is reached the honest fix is a filter, not a bigger
 * number.
 */

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Sites",
  robots: { index: false, follow: false },
};

const MAX_ROWS = 200;

export default async function AdminSitesPage() {
  await requireAdminUser();

  const [sites, total, unowned] = await Promise.all([
    prisma.site.findMany({
      orderBy: { createdAt: "desc" },
      take: MAX_ROWS,
      include: {
        owner: { select: { email: true } },
        crawlRuns: {
          orderBy: { createdAt: "desc" },
          take: 1,
          select: { score: true, status: true, createdAt: true, pagesCrawled: true },
        },
        propertyAccess: {
          select: { propertyUrl: true, account: { select: { email: true } } },
        },
      },
    }),
    prisma.site.count(),
    prisma.site.count({ where: { ownerId: null } }),
  ]);

  return (
    <div>
      <div className="page-head">
        <p className="section-label">Admin · sites</p>
        <h2>Every site</h2>
        <p className="muted small">
          {total === 1 ? "1 site." : `${total} sites.`}{" "}
          {total > sites.length ? `Showing the ${sites.length} most recent.` : ""}{" "}
          The same rows the product shows, without a tenancy filter. Read-only:
          removing a site still happens in the customer's own account, or by an
          operator, so the record of who did it stays honest.
        </p>
      </div>

      <div className="admin-summary">
        <span className="badge badge-muted">{total} sites</span>
        {unowned > 0 ? (
          <span className="badge badge-warn">{unowned} with no owner</span>
        ) : (
          <span className="badge badge-muted">all owned</span>
        )}
      </div>

      <div className="card table-card">
        <table className="sites">
          <caption className="visually-hidden">
            Sites, their owning account, latest crawl score and Search Console
            connection.
          </caption>
          <thead>
            <tr>
              <th scope="col">Site</th>
              <th scope="col">Owner</th>
              <th scope="col">Score</th>
              <th scope="col">Last crawl</th>
              <th scope="col">Connection</th>
            </tr>
          </thead>
          <tbody>
            {sites.map((site) => {
              const latest = site.crawlRuns[0];
              return (
                <tr key={site.id}>
                  <td>
                    <strong>{site.name ?? hostnameOf(site.origin)}</strong>
                    <div className="mono small muted">{site.origin}</div>
                  </td>
                  <td className="mono small">
                    {site.owner?.email ?? <span className="muted">unowned</span>}
                  </td>
                  <td>{latest?.score ?? "—"}</td>
                  <td>
                    {latest ? (
                      <>
                        {latest.status.toLowerCase()}
                        <div className="mono small muted">
                          {latest.createdAt.toLocaleString("en-GB")} ·{" "}
                          {latest.pagesCrawled} pages
                        </div>
                      </>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="small">
                    {site.propertyAccess ? (
                      <>
                        {site.propertyAccess.propertyUrl}
                        <div className="mono small muted">
                          {site.propertyAccess.account.email}
                        </div>
                      </>
                    ) : (
                      <span className="muted">not connected</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/**
 * `origin` is validated and normalised on write, so `new URL` cannot throw
 * here. This is belt-and-braces for rows written before that validation: one
 * malformed row must not take out the whole operator table.
 */
function hostnameOf(origin: string): string {
  try {
    return new URL(origin).hostname;
  } catch {
    return origin;
  }
}
