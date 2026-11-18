import Link from "next/link";
import { notFound } from "next/navigation";
import {
  loadSiteOverview,
  loadCombinedFindings,
  type CombinedFinding,
} from "@/lib/site/overview";
import type { Opportunity } from "@/lib/intel/opportunities";
import { loadSiteTrend, loadPageTrends, loadSyncHealth } from "@/lib/site/trend";
import { loadLatestReport, loadConsentState } from "@/lib/intel/strategy-service";
import { listAccountsForOwner } from "@/lib/gsc/service";
import { getSession, isOperator } from "@/lib/auth/session";
import { parseStoredReport, type StoredReport } from "@/lib/intel/report-schema";
import { scoreBand } from "@/lib/audit/scoring";
import { loadPromptReport } from "@/lib/audit/service";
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
import { PanelNav } from "./panel-nav";
import { loadContentBriefs } from "@/lib/intel/brief-service";
import { loadKeywordInsights } from "@/lib/intel/keyword-service";
import { Icon } from "@/components/icon";
import { isHttpHref } from "@/lib/security/urls";
import { ReportActions } from "./report-actions";
import { AuditRunControls } from "@/components/audit-run-controls";
import { CopyToLlmButton } from "@/components/copy-to-llm-button";
import { buildLlmPrompt } from "@/lib/audit/llm-prompt";
import { ScoreRing } from "@/components/score-ring";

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

/**
 * The priority block: the two numbers the product is built on, drawn.
 *
 * ## Why there is no effort bar
 *
 * Effort is not measured anywhere in this application. `Opportunity` carries
 * impressions, clicks, an estimated uplift, a score and a basis — there is no
 * hours field, no cost field, and no formula that derives one. The score is
 * built from impression weight, CTR severity and position proximity; it has no
 * effort term in it at all.
 *
 * So an "hours" bar here would be a number we made up, attached to a client's
 * site, in a report they are meant to act on. The value bar is drawn instead,
 * and the note says plainly that hours are not measured. The work itself is
 * described in the fix below, which is where the real signal is.
 *
 * ## Why value is normalised, and says so
 *
 * "100% of what?" is the question a bare bar invites. The denominator here is
 * the highest-value item in *this list*, which is stated in the caption rather
 * than left for the reader to guess. There is no absolute maximum for
 * estimated monthly clicks — it depends entirely on the site — so anything
 * else would be a lie dressed as a scale.
 *
 * The exact figure sits beside the bar as text because two bars at this width
 * that differ by 3% are indistinguishable, and the digits are not.
 */
function PriorityBlock({
  opportunity,
  maxValue,
}: {
  opportunity: Opportunity;
  /** Highest `estimatedMonthlyClicks` in the list, for normalisation. */
  maxValue: number;
}) {
  const value = opportunity.estimatedMonthlyClicks;
  // Never below a visible sliver: a non-zero estimate that rounds to a 0px bar
  // reads as "worthless", which is a different claim from "smaller than the
  // biggest item here".
  const width =
    maxValue > 0 ? Math.max(value > 0 ? 4 : 0, Math.round((value / maxValue) * 100)) : 0;
  const scoreWidth = Math.max(0, Math.min(100, Math.round(opportunity.score)));

  return (
    <div className="priority">
      <div className="priority-row priority-value">
        <span className="priority-label">Value</span>
        <span
          className="priority-track"
          role="img"
          aria-label={`${value.toLocaleString()} estimated extra clicks per month`}
        >
          <span className="priority-fill" style={{ width: `${width}%` }} />
        </span>
        <span className="priority-number">+{value.toLocaleString()}/mo</span>
      </div>

      <div className="priority-row priority-effort">
        <span className="priority-label">Priority</span>
        <span
          className="priority-track"
          role="img"
          aria-label={`Priority score ${scoreWidth} out of 100`}
        >
          <span className="priority-fill" style={{ width: `${scoreWidth}%` }} />
        </span>
        <span className="priority-number">{scoreWidth}/100</span>
      </div>

      <p className="priority-note">
        Value is estimated extra clicks per month against the highest-value item in
        this list; priority is the score this list is sorted by. Hours to fix are not
        measured, so the work is described below rather than scored.
      </p>
    </div>
  );
}

function FindingCard({
  finding,
  trend,
  maxValue,
}: {
  finding: CombinedFinding;
  trend: TrendData | null;
  /** Highest `estimatedMonthlyClicks` in the list, so value can be drawn. */
  maxValue: number;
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

      <PriorityBlock opportunity={opportunity} maxValue={maxValue} />

      <div className="action">
        <span className="action-label">Do this</span>
        <p>{opportunity.action}</p>
      </div>

      <footer className="finding-foot">
        <div className="pages">
          {opportunity.pages.map((page) =>
            isHttpHref(page) ? (
              <Link
                key={page}
                href={page}
                target="_blank"
                rel="noopener noreferrer"
                className="page-link"
              >
                {page.replace(/^https?:\/\//, "").replace(/\/$/, "")}
              </Link>
            ) : (
              // A non-web scheme in crawled data renders as text, never as a
              // link. `z.string().url()` accepts `javascript:` — it parses —
              // so the scheme check lives here, at render time.
              <span key={page} className="page-link">
                {page.replace(/^https?:\/\//, "").replace(/\/$/, "")}
              </span>
            ),
          )}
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

  // Every Google account this caller may use, so the panel can offer attaching
  // a property that is already authorised instead of running a fresh consent
  // flow. Scoped to accounts reaching this account's own sites — the unscoped
  // list would show every tenant's account emails on every site page.
  const session = await getSession();
  const accounts = session
    ? await listAccountsForOwner(session.user.id, {
        operator: await isOperator(),
      })
    : [];

  const findings = await loadCombinedFindings(id);
  const band = scoreBand(overview.latestCrawl?.score ?? 0);

  const hasData = findings.length > 0;

  /**
   * Denominator for the value bars. The biggest estimate *in this list*, not
   * some site-independent ceiling — there isn't one, and pretending otherwise
   * would make every item on a small site look worthless.
   */
  const maxEstimatedClicks = findings.reduce(
    (max, finding) => Math.max(max, finding.opportunity.estimatedMonthlyClicks),
    0,
  );

  // Trend, staleness and the stored report are independent of the findings, so
  // load them together rather than in sequence. Keywords reads the same crawl
  // and query rows, so it rides along here rather than costing a second round.
  const [siteTrend, syncHealth, storedReportRow, consent, keywords, briefs, promptReport] =
    await Promise.all([
      loadSiteTrend(id),
      loadSyncHealth(id),
      loadLatestReport(id),
      loadConsentState(id),
      loadKeywordInsights(id),
      loadContentBriefs(id),
      // The audit brief is a complete export, so it needs the last finished
      // crawl rather than the opportunity rollup alone. Loaded with the rest so
      // the workspace does not pay an extra round trip for it.
      overview.latestCrawl && overview.latestCrawl.status === "COMPLETE"
        ? loadPromptReport(overview.latestCrawl.id)
        : Promise.resolve(null),
    ]);

  const storedReport = storedReportRow ? parseStoredReport(storedReportRow) : null;

  const pageTrends = await loadPageTrends(
    id,
    findings.map((finding) => finding.opportunity.pages[0]).filter((url): url is string => Boolean(url)),
  );

  const llmPrompt = buildLlmPrompt({
    origin: overview.site.origin,
    score: overview.latestCrawl?.score ?? null,
    summary: overview.latestCrawl
      ? `${overview.latestCrawl.pagesCrawled} pages crawled`
      : null,
    crawl: promptReport
      ? {
          id: promptReport.id,
          startedAt: promptReport.startedAt,
          pagesCrawled: promptReport.pagesCrawled,
          pagesFailed: promptReport.pagesFailed,
          pageLimit: promptReport.site.pageLimit,
        }
      : null,
    findings: (promptReport?.issues ?? []).map((issue) => ({
      ruleCode: issue.ruleCode,
      severity: issue.severity,
      message: issue.message,
      detail: (issue.detail ?? null) as Record<string, unknown> | null,
      relatedUrl: issue.relatedUrl,
      pageUrl: issue.page?.url ?? null,
    })),
    pages: (promptReport?.pages ?? []).map((page) => ({
      url: page.url,
      statusCode: page.statusCode,
      title: page.title,
      metaDescription: page.metaDescription,
      canonicalUrl: page.canonicalUrl,
      wordCount: page.wordCount,
      headings: (page.headings ?? null) as Array<{ level: number; text: string }> | null,
      isIndexable: page.isIndexable,
      inboundInternalLinks: page.inboundInternalLinks,
      structuredTypes: page.structuredTypes,
      jsonLdValid: page.jsonLdValid,
    })),
    opportunities: findings.map((finding) => ({
      title: finding.opportunity.title,
      type: finding.opportunity.type,
      score: finding.opportunity.score,
      estimatedMonthlyClicks: finding.opportunity.estimatedMonthlyClicks,
      action: finding.opportunity.action,
      pages: finding.opportunity.pages,
      technicalIssues: finding.technicalIssues.map(
        (issue) => `${issue.ruleCode}: ${issue.message}`,
      ),
    })),
  });

  return (
    <>
      <div className="workspace-head" id="overview">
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

          <div className="workspace-actions">
            <AuditRunControls
              siteId={overview.site.id}
              origin={overview.site.origin}
              pageLimit={overview.site.pageLimit}
            />
            <ReportActions siteId={overview.site.id} />
            <CopyToLlmButton prompt={llmPrompt} />
          </div>
        </div>

        {/* Every entry points at a section that is unconditionally rendered
            below, plus the strategy plan only when one exists. A nav item whose
            target is not on the page is a link that does nothing, which is the
            exact failure this rail was designed to avoid. */}
        <PanelNav
          items={[
            { id: "overview", label: "Overview" },
            { id: "search-console", label: "Search Console" },
            { id: "priorities", label: "Priorities" },
            { id: "keywords", label: "Keywords" },
            { id: "competitors", label: "Competitors" },
            { id: "briefs", label: "Content briefs" },
            ...(storedReport ? [{ id: "strategy", label: "Strategy plan" }] : []),
          ]}
        />
      </div>

      {overview.gsc.connected ? (
        <SyncStalenessBanner message={syncHealth.message} status={syncHealth.status} />
      ) : null}

      <div className="overview-grid">
        <div className="card stat-card">
          <ScoreRing
            score={overview.latestCrawl?.score ?? null}
            tone={band.tone}
            size={96}
          />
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

      <section className="findings panel-section" id="priorities">
        <h3 className="section-title">What to do next</h3>

        {!hasData ? (
          <div className="empty-state">
            <span className="empty-state-icon" aria-hidden="true">
              <Icon name="search-console" size={22} />
            </span>
            <p className="empty-state-title">No opportunities yet</p>
            <p>
              Connect Search Console below to pull real performance data —
              impressions, positions and clicks. That is what turns this from a
              checklist into a prioritised plan.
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
                  maxValue={maxEstimatedClicks}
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