"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Spinner } from "@/components/spinner";
import { Icon } from "@/components/icon";
import { PROCESS_KIND_HEADER, PROCESS_LABEL_HEADER } from "@/lib/ui/process-store";

const DIRECTION_COPY: Record<string, { label: string; tone: string; glyph: string }> = {
  IMPROVING: { label: "Improving", tone: "trend-good", glyph: "▲" },
  DECLINING: { label: "Declining", tone: "trend-bad", glyph: "▼" },
  FLAT: { label: "Flat", tone: "trend-flat", glyph: "■" },
  UNKNOWN: { label: "Not enough data", tone: "trend-unknown", glyph: "·" },
};

export interface TrendData {
  direction: string;
  summary: string;
  clickChangePercent: number | null;
  impressionChangePercent: number | null;
  positionChange: number | null;
  dataPoints: number;
}

export interface SeriesPoint {
  date: string;
  clicks: number;
  impressions: number;
  position: number;
}

/**
 * Site-level trend with a sparkline.
 *
 * The sparkline is drawn as an inline SVG rather than a chart library: it is one
 * series, and pulling in a charting dependency for it would be the heaviest
 * thing in the project.
 */
export function TrendCard({
  trend,
  series,
  recentClicks,
  recentImpressions,
}: {
  trend: TrendData;
  series: SeriesPoint[];
  recentClicks: number;
  recentImpressions: number;
}) {
  const copy = DIRECTION_COPY[trend.direction] ?? DIRECTION_COPY.UNKNOWN!;

  return (
    <div className="card trend-card">
      <div className="gsc-head">
        <h3>Traffic trend</h3>
        <span className={`trend-pill ${copy.tone}`}>
          <span aria-hidden="true">{copy.glyph}</span> {copy.label}
        </span>
      </div>

      <div className="trend-stats">
        <div className="stat">
          <span className="stat-value">{recentClicks.toLocaleString()}</span>
          <span className="stat-label">clicks, last 14 days</span>
        </div>
        <div className="stat">
          <span className="stat-value">{recentImpressions.toLocaleString()}</span>
          <span className="stat-label">impressions, last 14 days</span>
        </div>
        <div className="stat">
          <span className="stat-value">{trend.dataPoints}</span>
          <span className="stat-label">days tracked</span>
        </div>
      </div>

      {series.length > 1 ? <Sparkline series={series} /> : null}

      <p className="small muted trend-summary">{trend.summary}</p>
    </div>
  );
}

function Sparkline({ series }: { series: SeriesPoint[] }) {
  const width = 600;
  const height = 70;

  const values = series.map((point) => point.clicks);
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);

  const range = max - min || 1;
  const step = width / Math.max(series.length - 1, 1);

  const points = series
    .map((point, index) => {
      const x = index * step;
      const y = height - ((point.clicks - min) / range) * (height - 8) - 4;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  const area = `0,${height} ${points} ${width},${height}`;
  const gradientId = "spark-fill";

  return (
    <svg
      className="sparkline"
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={`Clicks over the last ${series.length} days`}
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.35" />
          <stop offset="100%" stopColor="var(--accent)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon points={area} fill={`url(#${gradientId})`} />
      <polyline
        points={points}
        fill="none"
        stroke="var(--accent)"
        strokeWidth="2"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

/** Per-page trend badge shown inside a finding card. */
export function PageTrendBadge({ trend }: { trend: TrendData }) {
  const copy = DIRECTION_COPY[trend.direction] ?? DIRECTION_COPY.UNKNOWN!;
  const title =
    trend.clickChangePercent !== null
      ? `Median daily clicks ${trend.clickChangePercent > 0 ? "up" : "down"} ${Math.abs(trend.clickChangePercent).toFixed(0)}% over the last 14 days`
      : trend.summary;

  return (
    <span className={`trend-badge ${copy.tone}`} title={title}>
      <span aria-hidden="true">{copy.glyph}</span> {copy.label}
    </span>
  );
}

export function SyncStalenessBanner({ message, status }: { message: string; status: string }) {
  if (status === "ok" || status === "never") return null;

  return (
    <div className={`staleness staleness-${status}`} role="status">
      {status === "failed" ? "⚠ " : "ⓘ "}
      {message}
    </div>
  );
}

/** Button that triggers strategy report generation. */
export function GenerateStrategyButton({
  siteId,
  hasApiKey,
  hasReport,
  hasConsent,
}: {
  siteId: string;
  hasApiKey: boolean;
  hasReport: boolean;
  hasConsent: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Consent gates this. Surfacing the reason rather than a disabled button is
  // the difference between "something is wrong" and "here is what to do".
  const blocked = !hasApiKey || !hasConsent;

  async function generate() {
    setBusy(true);
    setError(null);

    try {
      const response = await fetch("/api/strategy", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          [PROCESS_LABEL_HEADER]: "Generating strategy plan",
          [PROCESS_KIND_HEADER]: "strategy",
        },
        body: JSON.stringify({ siteId }),
      });

      const data = await response.json();

      if (!response.ok) {
        setError(data.error ?? "Could not generate a report.");
        return;
      }

      router.refresh();
    } catch {
      setError("Could not reach the server.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="strategy-actions">
      <button className="button" onClick={generate} disabled={busy || blocked}>
        {busy ? (
          <>
            <Spinner /> Writing plan…
          </>
        ) : (
          <>
            <Icon name="sparkle" size={16} />
            {hasReport ? "Regenerate plan" : "Generate strategy plan"}
          </>
        )}
      </button>

      {!hasApiKey ? (
        <p className="small muted">
          Add <code className="inline">OPENAI_API_KEY</code> to generate the written
          plan. The ranked opportunities above are computed without it.
        </p>
      ) : !hasConsent ? (
        <p className="small muted">
          Grant AI processing consent below to enable the written plan. The ranked
          opportunities are computed locally and are unaffected.
        </p>
      ) : null}

      {error ? <p className="small tone-bad">{error}</p> : null}
    </div>
  );
}
