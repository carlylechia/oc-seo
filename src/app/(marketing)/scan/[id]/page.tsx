import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { scoreBand } from "@/lib/audit/scoring";
import { SEVERITY_ORDER, type Severity } from "@/lib/audit/types";
import { brandIssues } from "@/lib/leads/brand-issues";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Your site report",
  description: "A technical SEO report, generated from a crawl of your own site.",
  // A tokenised crawl id is not a public URL and should never be indexed.
  robots: { index: false, follow: false },
};

/**
 * Public report for someone who has not signed up.
 *
 * Reachable by `crawlRunId`, which is a cuid — unguessable but not a secret. That
 * is deliberate and worth being explicit about: this page exposes a *crawl of a
 * site its owner already gave us the address of*, so there is no third party's
 * data in it. It is not a tenancy boundary and does not pretend to be one; the
 * workspace behind `/sites/[id]` is auth-gated and this is not.
 *
 * Signed-in users are sent to the workspace instead, which has Search Console
 * data and the rest of the product.
 */
export default async function ScanReportPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const run = await prisma.crawlRun.findUnique({
    where: { id },
    select: {
      id: true,
      status: true,
      score: true,
      pagesCrawled: true,
      pagesFailed: true,
      createdAt: true,
      site: { select: { origin: true } },
      issues: {
        orderBy: [{ severity: "asc" }, { ruleCode: "asc" }],
        select: {
          ruleCode: true,
          severity: true,
          message: true,
          detail: true,
          relatedUrl: true,
          page: { select: { normalizedUrl: true } },
        },
      },
    },
  });

  if (!run) notFound();

  const hostname = new URL(run.site.origin).hostname;
  const band = scoreBand(run.score ?? 0);

  // Group by rule, keeping the worst instance. Otherwise a site with one missing
  // title on 40 pages reads as 40 separate problems.
  const grouped = new Map<
    string,
    { ruleCode: string; severity: Severity; message: string; detail: unknown; count: number; example?: string }
  >();

  for (const issue of run.issues) {
    const existing = grouped.get(issue.ruleCode);
    if (existing) {
      existing.count += 1;
      continue;
    }
    grouped.set(issue.ruleCode, {
      ruleCode: issue.ruleCode,
      severity: issue.severity as Severity,
      message: issue.message,
      detail: issue.detail,
      count: 1,
      example: issue.page?.normalizedUrl ?? issue.relatedUrl ?? undefined,
    });
  }

  const findings = [...grouped.values()]
    .sort(
      (a, b) =>
        SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity),
    );

  return (
    <>
      <section className="section section-lead scan-report-head">
        <div className="container">
          <p className="eyebrow">Report</p>
          <div className="scan-report-title-row">
            <div>
              <h1 className="page-title">{hostname}</h1>
              <p className="muted">
                Crawled {run.createdAt.toLocaleDateString("en-GB")} ·{" "}
                {run.pagesCrawled} page{run.pagesCrawled === 1 ? "" : "s"} fetched
                {run.pagesFailed > 0 ? `, ${run.pagesFailed} failed` : ""}
              </p>
            </div>
            <div className="score-block">
              <span className={`score-value tone-${band.tone}`}>{run.score ?? "—"}</span>
              <span className="score-band">{band.label}</span>
            </div>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="container">
          {findings.length === 0 ? (
            <div className="card">
              <p className="muted">
                Nothing flagged. On a ten-page crawl that is worth reading as{" "}
                <em>not enough pages to be confident</em> rather than{" "}
                <em>nothing is wrong</em> — a larger site usually surfaces more.
              </p>
            </div>
          ) : (
            <>
              <p className="muted small section-note">
                {findings.length} distinct issue{findings.length === 1 ? "" : "s"},{" "}
                most severe first. Where a rule fired on more than one page it is
                listed once with a count.
              </p>

              <div className="findings">
                {findings.map((finding) => {
                  const evidence = brandIssues(finding.detail);
                  return (
                    <article key={finding.ruleCode} className="card finding">
                      <div className="finding-head">
                        <span className={`badge badge-${finding.severity.toLowerCase()}`}>
                          {finding.severity}
                        </span>
                        {finding.count > 1 ? (
                          <span className="small muted">
                            {finding.count} pages
                          </span>
                        ) : null}
                      </div>
                      <p className="issue-message">{finding.message}</p>
                      {evidence.length > 0 ? (
                        <ul className="issue-evidence">
                          {evidence.map((line) => (
                            <li key={line} className="mono small">
                              {line}
                            </li>
                          ))}
                        </ul>
                      ) : null}
                      {finding.example ? (
                        <p className="small muted finding-url">{finding.example}</p>
                      ) : null}
                    </article>
                  );
                })}
              </div>
            </>
          )}

          <div className="card notice-card scan-cta">
            <h3 className="aside-title">This was ten pages</h3>
            <p>
              An account gets 100 pages per crawl, Search Console integration, and
              every fix ranked by the traffic it recovers per hour of your time —
              which is the part that turns a list into a plan.
            </p>
            <Link href="/signup" className="button">
              Get the full report
            </Link>
          </div>

          <p className="small muted scan-report-disclaimer">
            These are issues verifiable from your page source. This is not a
            prediction of rankings, and it says nothing about backlinks.{" "}
            <Link href="/legal/terms">Terms</Link>.
          </p>
        </div>
      </section>
    </>
  );
}
