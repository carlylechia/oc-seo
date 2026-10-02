import Link from "next/link";
import { notFound } from "next/navigation";
import {
  loadSiteOverview,
  loadCombinedFindings,
  type CombinedFinding,
} from "@/lib/site/overview";
import { loadSiteTrend, loadPageTrends, loadSyncHealth } from "@/lib/site/trend";
import { loadLatestReport, loadConsentState } from "@/lib/intel/strategy-service";
import { listAccounts } from "@/lib/gsc/service";
import { parseStoredReport, type StoredReport } from "./report-schema";
import { scoreBand } from "@/lib/audit/scoring";
import { GscPanel } from "./gsc-panel";
import { ConsentPanel } from "./consent-panel";
import {
  TrendCard,
  PageTrendBadge,
  SyncStalenessBanner,
  GenerateStrategyButton,
  type TrendData,
} from "./trend-parts";
import { StrategyReport } from "./strategy-report";
import { KeywordPanel } from "./keyword-panel";
import { CompetitorPanel } from "./competitor-panel";
import { BriefPanel } from "./brief-panel";
import { loadContentBriefs } from "@/lib/intel/brief-service";
import { loadKeywordInsights } from "@/lib/intel/keyword-service";

export const dynamic = "force-dynamic";

const OPPORTUNITY_LABELS: Record<string, { label: string; blurb: string }> = {
  CTR_DEFICIT: {
    label: "CTR deficit",
    blurb: "Ranks well, is not being clicked. Usually a title problem, not an authority problem.",
  },
  STRIKING_DISTANCE: {
    label: "One push from page 1",
    blurb: "Positions 5-20 with real impressions.",
  },
  CANNIBALISATION: {
    label: "Competing pages",
    blurb: "Several pages chasing one query, splitting the signals.",
  },
  ZERO_CLICK: {
    label: "Zero-click",
    blurb: "Shown often, clicked almost never. Something is answering above the fold.",
  },
};

function EffortBadge({ effort }: { effort: string }) {
  const tone =
    effort === "QUICK_WIN" ? "badge-good" : effort === "MODERATE" ? "badge-warn" : "badge-muted";
  return <span className={`badge ${tone}`}>{effort.replace("_", " ").toLowerCase()}</span>;
}

function FindingCard({
  finding,
  trend,
}: {
  finding: CombinedFinding;
  trend: TrendData | null;
}) {
  const { opportunity, technicalIssues, compounded } = finding;
  const meta = OPPORTUNITY_LABELS[opportunity.type] ?? {
    label: opportunity.type,
    blurb: "",
  };

  return (
    <article className="card finding">
      <header className="finding-head">
        <div>
          <span className={`badge badge-${opportunity.type.toLowerCase()}`}>{meta.label}</span>
          <h3>{opportunity.title}</h3>
        </div>
        <div className="finding-score">
          <div className="score-num">{Math.round(opportunity.score)}</div>
          <div className="score-cap">opportunity</div>
        </div>
      </header>

      <p className="muted small">{meta.blurb}</p>
      <p className="rationale">{opportunity.rationale}</p>

      <div className="stat-row">
        <div className="stat">
          <span className="stat-value">{opportunity.impressions.toLocaleString()}</span>
          <span className="stat-label">impressions/mo</span>
        </div>
        <div className="stat">
          <span className="stat-value">{opportunity.clicks.toLocaleString()}</span>
          <span className="stat-label">clicks now</span>
        </div>
        <div className="stat">
          <span className="stat-value tone-good">
            +{opportunity.estimatedMonthlyClicks.toLocaleString()}
          </span>
          <span className="stat-label">estimated/mo</span>
        </div>
        {trend ? (
          <div className="stat stat-trend">
            <PageTrendBadge trend={trend} />
            <span className="stat-label">last 14 days</span>
          </div>
        ) : null}
      </div>

      {opportunity.queries.length > 0 ? (
        <div className="queries">
          <span className="queries-label">Top queries</span>
          {opportunity.queries.map((query) => (
            <span className="query-chip" key={query}>
              {query}
            </span>
          ))}
        </div>
      ) : null}

      {compounded ? (
        <div className="compounded">
          <strong>
            Also flagged by the technical audit ({technicalIssues.length} issue
            {technicalIssues.length === 1 ? "" : "s"} on this page)
          </strong>
          <ul>
            {technicalIssues.slice(0, 4).map((issue, index) => (
              <li key={`${issue.ruleCode}-${index}`}>
                <span className={`sev-tag sev-${issue.severity}`}>{issue.severity}</span>
                {issue.message}
              </li>
            ))}
          </ul>
          <p className="small muted">
            Fixing only one half of this is likely to show no result. Start with the
            technical issue, then the opportunity above.
          </p>
        </div>
      ) : null}

      <div className="action">
        <span className="action-label">Do this</span>
        <p>{opportunity.action}</p>
      </div>

      <footer className="finding-foot">
        <div className="pages">
          {opportunity.pages.map((page) => (
            <Link key={page} href={page} target="_blank" className="page-link">
              {page.replace(/^https?:\/\//, "").replace(/\/$/, "")}
            </Link>
          ))}
        </div>
      </footer>

      <details className="basis">
        <summary>How this was calculated</summary>
        <p>{opportunity.basis}</p>
      </details>
    </article>
  );
}

export default async function SiteWorkspace({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const overview = await loadSiteOverview(id);
  if (!overview) notFound();

  // Every Google account we hold, so the panel can offer attaching a property
  // that is already authorised instead of running a fresh consent flow.
  const accounts = await listAccounts();

  const findings = await loadCombinedFindings(id);
  const band = scoreBand(overview.latestCrawl?.score ?? 0);

  const hasData = findings.length > 0;

  // Trend, staleness and the stored report are independent of the findings, so
  // load them together rather than in sequence. Keywords reads the same crawl
  // and query rows, so it rides along here rather than costing a second round.
  const [siteTrend, syncHealth, storedReportRow, consent, keywords, briefs] =
    await Promise.all([
      loadSiteTrend(id),
      loadSyncHealth(id),
      loadLatestReport(id),
      loadConsentState(id),
      loadKeywordInsights(id),
      loadContentBriefs(id),
    ]);

  const storedReport = storedReportRow ? parseStoredReport(storedReportRow) : null;

  const pageTrends = await loadPageTrends(
    id,
    findings.map((finding) => finding.opportunity.pages[0]).filter((url): url is string => Boolean(url)),
  );

  return (
    <>
      <div className="workspace-head">
        <div>
          <h2>{new URL(overview.site.origin).hostname}</h2>
          <p className="muted small">
            <Link href="/app">All sites</Link>
            {overview.latestCrawl ? (
              <>
                {" · "}
                <Link href={`/audits/${overview.latestCrawl.id}`}>Technical audit</Link>
              </>
            ) : null}
          </p>
        </div>
      </div>

      {overview.gsc.connected ? (
        <SyncStalenessBanner message={syncHealth.message} status={syncHealth.status} />
      ) : null}

      <div className="overview-grid">
        <div className="card stat-card">
          <div className={`score-figure tone-${band.tone}`}>
            {overview.latestCrawl?.score ?? "—"}
          </div>
          <div className="stat-label">
            technical score{overview.latestCrawl ? ` · ${band.label}` : " · not yet audited"}
          </div>
          {overview.latestCrawl ? (
            <p className="small muted">
              {overview.latestCrawl.pagesCrawled} pages ·{" "}
              {overview.latestCrawl.createdAt.toLocaleDateString()}
            </p>
          ) : null}
        </div>

        <div className="card stat-card">
          <div className="score-figure">{findings.length}</div>
          <div className="stat-label">prioritised opportunities</div>
          <p className="small muted">
            {overview.queryRows.toLocaleString()} Search Console rows analysed
          </p>
        </div>

        <GscPanel
          siteId={overview.site.id}
          connected={overview.gsc.connected}
          propertyUrl={overview.gsc.propertyUrl}
          accountEmail={overview.gsc.accountEmail}
          lastSyncAt={overview.gsc.lastSyncAt ? overview.gsc.lastSyncAt.toISOString() : null}
          lastError={overview.gsc.lastError}
          note={overview.gsc.note}
          accounts={accounts}
        />
      </div>

      {siteTrend ? (
        <div className="overview-grid overview-grid-wide">
          <TrendCard
            trend={siteTrend.trend}
            series={siteTrend.series}
            recentClicks={siteTrend.recentClicks}
            recentImpressions={siteTrend.recentImpressions}
          />
        </div>
      ) : null}

      <GenerateStrategyButton
        siteId={overview.site.id}
        hasApiKey={Boolean(process.env.OPENAI_API_KEY)}
        hasReport={Boolean(storedReport)}
        hasConsent={consent?.granted === true}
      />

      {storedReport ? <StrategyReport report={storedReport} /> : null}

      <ConsentPanel
        siteId={overview.site.id}
        connected={overview.gsc.connected}
        granted={consent?.granted === true}
        grantedAt={consent?.grantedAt ? consent.grantedAt.toISOString() : null}
        accountEmail={overview.gsc.accountEmail}
      />

      <section className="findings">
        <h3 className="section-title">What to do next</h3>

        {!hasData ? (
          <div className="card">
            <p className="muted">
              No opportunities yet. Connect Search Console below to pull real
              performance data — impressions, positions and clicks. That is what
              turns this from a checklist into a prioritised plan.
            </p>
          </div>
        ) : (
          <>
            <p className="muted small section-note">
              Ranked by expected traffic recovered per hour of work. Estimated
              clicks are extrapolated from published CTR benchmarks, not measured
              outcomes.
            </p>
            {findings.map((finding) => {
              const page = finding.opportunity.pages[0];
              const trend = page ? (pageTrends.get(page) ?? null) : null;
              return (
                <FindingCard
                  key={`${finding.opportunity.type}-${page ?? "x"}-${finding.opportunity.score}`}
                  finding={finding}
                  trend={trend}
                />
              );
            })}
          </>
        )}
      </section>

      <KeywordPanel
        siteId={id}
        opportunities={keywords.opportunities}
        note={keywords.note}
        meta={keywords.meta}
      />

      <CompetitorPanel siteId={id} />

      <BriefPanel briefs={briefs.briefs} note={briefs.note} />
    </>
  );
}