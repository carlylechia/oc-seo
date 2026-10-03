import { useId } from "react";
import type { CSSProperties } from "react";

/**
 * The Climb — the product's brand emblem.
 *
 * ## What it is
 *
 * A mission-control scene in miniature: a navy glass plate carrying the
 * audit bars (the logo's three bars, amplified to five), a health-score ring
 * that draws itself, a rank pill climbing #8 → #1, and a recovery sparkline
 * — ringed by a precessing orbit ellipse, a search glass drifting overhead,
 * and a connected Search Console pill docked beneath. Every element is a
 * piece of the product's vocabulary: search, audit, rank, recovery.
 *
 * ## What it is not
 *
 * It is motif, not report. The score, the ranks and the sparkline use the
 * product's own visual language but measure nothing: no axis, no site, no
 * values that could be read as the reader's own, and the whole composition
 * is aria-hidden decoration floating in space — a context no real report
 * could be mistaken for. That is why, unlike the audit mock it replaced, it
 * carries no "Example" qualifier: there is nothing on it to qualify.
 *
 * ## Reuse
 *
 * The same emblem seals the auth aside and the scan funnel in compact form
 * (satellites off — at 150px they would be clutter, not information). One
 * component, one SVG, three sizes: the identity is the repetition.
 *
 * Server component, all motion CSS. The global reduced-motion rule resolves
 * every loop to its resting state.
 */

const BARS = [
  { x: 177, h: 24 },
  { x: 221, h: 38 },
  { x: 265, h: 30 },
  { x: 309, h: 50 },
  { x: 353, h: 64 },
] as const;

const BAR_BASELINE = 398;
const BAR_WIDTH = 30;

export function BrandGraphic({ compact = false }: { compact?: boolean }) {
  // Gradient, clip and filter IDs are instance-scoped: the emblem appears
  // once per page today, but an `id` collision from a second instance would
  // silently rewire every fill to the first definition.
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const edge = `bgEdge${uid}`;
  const bars = `bgBars${uid}`;
  const core = `bgCore${uid}`;
  const area = `bgArea${uid}`;
  const glow = `bgGlow${uid}`;
  const plateClip = `bgClip${uid}`;
  const soft = `bgSoft${uid}`;

  return (
    <div
      className={`brand-graphic${compact ? " is-compact" : ""}`}
      aria-hidden="true"
    >
      {/* Cropped to the ink, not the canvas: the window (12 22 536 516) keeps
          the composition's centre on (280, 280) — so every rotation origin
          still holds — while trimming the transparent margin that left the
          emblem floating small inside its own column. */}
      <svg className="brand-svg" viewBox="12 22 536 516" focusable="false">
        <defs>
          <linearGradient id={edge} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#4f7cff" />
            <stop offset="1" stopColor="#20d9ff" />
          </linearGradient>
          <linearGradient id={bars} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#20d9ff" />
            <stop offset="1" stopColor="#4f7cff" />
          </linearGradient>
          <radialGradient id={core} cx="0.5" cy="0.34" r="0.95">
            <stop offset="0" stopColor="#1d3050" />
            <stop offset="1" stopColor="#101c33" />
          </radialGradient>
          <linearGradient id={area} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#20d9ff" stopOpacity="0.38" />
            <stop offset="1" stopColor="#20d9ff" stopOpacity="0" />
          </linearGradient>
          <radialGradient id={glow} cx="0.5" cy="0.5" r="0.5">
            <stop offset="0" stopColor="#4f7cff" stopOpacity="0.22" />
            <stop offset="1" stopColor="#4f7cff" stopOpacity="0" />
          </radialGradient>
          <clipPath id={plateClip}>
            <rect x="112" y="132" width="336" height="296" rx="40" />
          </clipPath>
          <filter id={soft} x="-40%" y="-40%" width="180%" height="180%">
            <feDropShadow
              dx="0"
              dy="10"
              stdDeviation="12"
              floodColor="#101c33"
              floodOpacity="0.22"
            />
          </filter>
        </defs>

        {/* Ambient glow the plate sits in. */}
        <ellipse cx="280" cy="280" rx="215" ry="185" fill={`url(#${glow})`} />

        {/* Orbit ellipse. Rotating a tilted ellipse precesses its plane — the
            whole track visibly wobbles rather than spinning in place. */}
        <g className="brand-ring-a">
          <ellipse
            cx="280"
            cy="280"
            rx="252"
            ry="150"
            transform="rotate(-18 280 280)"
            fill="none"
            stroke="#94a3b8"
            strokeOpacity="0.42"
            strokeWidth="1.5"
            strokeDasharray="2 10"
          />
        </g>
        <g className="brand-ring-b">
          <circle
            cx="280"
            cy="280"
            r="232"
            fill="none"
            stroke="#4f7cff"
            strokeOpacity="0.3"
            strokeWidth="1.5"
            strokeDasharray="1 9"
          />
          <circle cx="280" cy="48" r="3.5" fill="#4f7cff" opacity="0.75" />
          <circle cx="48" cy="280" r="3.5" fill="#4f7cff" opacity="0.75" />
        </g>

        {/* The plate cluster, scaled 1.12× about the composition centre so the
            bordered square dominates the column instead of floating in it.
            One static transform on the group — never animated, so it composes
            freely with the CSS loops inside. Scaled extremes (92–468,
            114–446) stay inside the cropped window. */}
        <g transform="translate(280 280) scale(1.12) translate(-280 -280)">
        {/* The plate. */}
        <rect
          x="112"
          y="132"
          width="336"
          height="296"
          rx="40"
          fill={`url(#${core})`}
          stroke={`url(#${edge})`}
          strokeWidth="3.5"
        />

        {/* Light sweep across the glass, clipped to the plate. */}
        <g clipPath={`url(#${plateClip})`}>
          <rect
            className="brand-sheen"
            x="30"
            y="40"
            width="110"
            height="480"
            fill="#ffffff"
            opacity="0.08"
            transform="rotate(18 85 280)"
          />
        </g>
        <ellipse cx="280" cy="176" rx="120" ry="30" fill="#ffffff" opacity="0.05" />

        {/* Header: mini logo echo, title, live pulse. */}
        <rect x="140" y="156" width="30" height="30" rx="9" fill={`url(#${edge})`} />
        <rect x="147" y="170" width="4" height="9" rx="2" fill="#fff" opacity="0.6" />
        <rect x="153" y="166" width="4" height="13" rx="2" fill="#fff" opacity="0.85" />
        <rect x="159" y="162" width="4" height="17" rx="2" fill="#fff" />
        <text
          x="178"
          y="177"
          fontSize="13"
          fontWeight="600"
          letterSpacing="2.5"
          fill="#b6c2d6"
        >
          SITE AUDIT
        </text>
        <circle cx="408" cy="171" r="9" fill="#20d9ff" opacity="0.18" className="brand-ping" />
        <circle cx="408" cy="171" r="4.5" fill="#20d9ff" />

        {/* Score ring: track, drawing arc, number, caption. */}
        <circle
          cx="196"
          cy="252"
          r="44"
          fill="none"
          stroke="#ffffff"
          strokeOpacity="0.1"
          strokeWidth="10"
        />
        <circle
          className="brand-arc"
          cx="196"
          cy="252"
          r="44"
          fill="none"
          stroke={`url(#${edge})`}
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray="260 277"
          transform="rotate(-90 196 252)"
        />
        <text
          x="196"
          y="270"
          textAnchor="middle"
          fontSize="54"
          fontWeight="700"
          letterSpacing="-2"
          fill="#ffffff"
        >
          94
        </text>
        <text
          x="196"
          y="322"
          textAnchor="middle"
          fontSize="11"
          letterSpacing="1.5"
          fill="#b6c2d6"
        >
          HEALTH SCORE
        </text>

        {/* Rank pill. */}
        <rect
          x="262"
          y="190"
          width="146"
          height="54"
          rx="16"
          fill="#ffffff"
          fillOpacity="0.07"
          stroke="#4f7cff"
          strokeOpacity="0.45"
          strokeWidth="1.5"
        />
        <text
          x="335"
          y="214"
          textAnchor="middle"
          fontSize="20"
          fontWeight="700"
          letterSpacing="-0.5"
          fill="#ffffff"
        >
          #8 → #1
        </text>
        <text
          x="335"
          y="232"
          textAnchor="middle"
          fontSize="9.5"
          letterSpacing="1.5"
          fill="#b6c2d6"
        >
          POSITIONS GAINED
        </text>

        {/* Recovery sparkline: area wash, drawn line, glowing end dot. The
            curve stays below the rank pill throughout its rise — the two
            overlap nowhere, which is checked by coordinate, not by eye. */}
        <path
          className="brand-area"
          d="M262 302 C 285 298, 295 284, 313 280 S 348 270, 368 262 S 400 250, 418 246 L418 308 L262 308 Z"
          fill={`url(#${area})`}
        />
        <path
          className="brand-spark-line"
          pathLength={1}
          d="M262 302 C 285 298, 295 284, 313 280 S 348 270, 368 262 S 400 250, 418 246"
          fill="none"
          stroke="#20d9ff"
          strokeWidth="3"
          strokeLinecap="round"
        />
        <circle cx="418" cy="246" r="9" fill="#20d9ff" opacity="0.2" className="brand-ping" />
        <circle cx="418" cy="246" r="4.5" fill="#20d9ff" />
        <text x="262" y="324" fontSize="12" fontWeight="600" fill="#20d9ff">
          +clicks recovered
        </text>

        {/* Chart grid under the bars. */}
        <g stroke="#ffffff" strokeOpacity="0.08" strokeWidth="1">
          <line x1="150" y1="352" x2="410" y2="352" />
          <line x1="150" y1="375" x2="410" y2="375" />
        </g>

        {/* The audit bars, breathing. */}
        <g>
          {BARS.map((bar, index) => (
            <rect
              key={bar.x}
              className="brand-bar"
              style={{ "--i": index } as CSSProperties}
              x={bar.x}
              y={BAR_BASELINE - bar.h}
              width={BAR_WIDTH}
              height={bar.h}
              rx="7"
              fill={`url(#${bars})`}
            />
          ))}
        </g>
        </g>

        {/* Twinkles where the work lands. */}
        <g stroke="#20d9ff" strokeWidth="2.5" strokeLinecap="round" fill="none">
          <path className="brand-spark" style={{ "--i": 0 } as CSSProperties} d="M448 118h12M454 112v12" />
          <path className="brand-spark" style={{ "--i": 1 } as CSSProperties} d="M96 218h10M101 213v10" />
          <path className="brand-spark" style={{ "--i": 2 } as CSSProperties} d="M470 330h9M474.5 325.5v9" />
        </g>

        {/* Satellites: the drifting glass, the docked Search Console pill. */}
        <g className="brand-sat brand-sat-a">
          <circle cx="122" cy="104" r="42" fill="#4f7cff" opacity="0.1" />
          <circle
            cx="122"
            cy="104"
            r="27"
            fill="#101c33"
            fillOpacity="0.82"
            stroke="#ffffff"
            strokeOpacity="0.92"
            strokeWidth="5"
          />
          <path
            d="M112 98 A 13 13 0 0 1 125 92"
            fill="none"
            stroke="#ffffff"
            strokeOpacity="0.75"
            strokeWidth="4"
            strokeLinecap="round"
          />
          <line
            x1="142"
            y1="124"
            x2="159"
            y2="141"
            stroke="#ffffff"
            strokeOpacity="0.92"
            strokeWidth="8"
            strokeLinecap="round"
          />
        </g>
        <g className="brand-sat brand-sat-b" filter={`url(#${soft})`}>
          <rect x="344" y="428" width="176" height="56" rx="17" fill="#ffffff" />
          <circle cx="370" cy="456" r="7" fill="#15803d" />
          <circle cx="370" cy="456" r="11" fill="#15803d" opacity="0.18" className="brand-ping" />
          <text x="384" y="453" fontSize="13.5" fontWeight="600" fill="#0f172a">
            Search Console
          </text>
          <text x="384" y="469" fontSize="10.5" letterSpacing="1" fill="#5b6b82">
            CONNECTED
          </text>
        </g>
      </svg>
    </div>
  );
}
