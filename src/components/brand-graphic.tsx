import { useId } from "react";

/**
 * The Climb — the product's brand emblem.
 *
 * ## What it is
 *
 * A search magnifier orbiting a navy plate of rising signal bars, with a
 * dashed trajectory climbing to the #1 position. Every element is a piece of
 * the product's vocabulary: the glass is *search*, the bars are the audit
 * (the logo's three bars, amplified to five), the trajectory is a ranking
 * climbing, and the chips name the two ends of the value story — positions
 * gained, clicks recovered.
 *
 * ## What it is not
 *
 * It carries no figures, so unlike the audit mock it replaced, it needs no
 * "Example" qualifier. `#8 → #1` is a shape — two ranks and an arrow — with
 * no axis, no units and no site attached; `+clicks` has deliberately no
 * number on it. Nothing here can be mistaken for a measurement of the
 * reader's site, which is the line the landing page does not cross.
 *
 * ## Reuse
 *
 * The same emblem seals the auth aside and the scan funnel in compact form
 * (chips off — at 150px they would be clutter, not information). One
 * component, one SVG, three sizes: the identity is the repetition.
 *
 * Server component, `aria-hidden`, all motion CSS. The global
 * reduced-motion rule resolves every loop to its resting state.
 */

const BARS = [
  { x: 150, h: 64 },
  { x: 188.5, h: 96 },
  { x: 227, h: 74 },
  { x: 265.5, h: 124 },
  { x: 304, h: 152 },
] as const;

const BASELINE = 312;

export function BrandGraphic({ compact = false }: { compact?: boolean }) {
  // Gradient and marker IDs are instance-scoped: the emblem appears once per
  // page today, but an `id` collision from a second instance would silently
  // rewire every fill to the first definition.
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const edge = `bgEdge${uid}`;
  const bars = `bgBars${uid}`;
  const core = `bgCore${uid}`;
  const arrow = `bgArrow${uid}`;

  return (
    <div
      className={`brand-graphic${compact ? " is-compact" : ""}`}
      aria-hidden="true"
    >
      <svg
        className="brand-svg"
        viewBox="0 0 480 480"
        focusable="false"
      >
        <defs>
          <linearGradient id={edge} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#4f7cff" />
            <stop offset="1" stopColor="#20d9ff" />
          </linearGradient>
          <linearGradient id={bars} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#20d9ff" />
            <stop offset="1" stopColor="#4f7cff" />
          </linearGradient>
          <radialGradient id={core} cx="0.5" cy="0.36" r="0.9">
            <stop offset="0" stopColor="#1b2c4b" />
            <stop offset="1" stopColor="#101c33" />
          </radialGradient>
          <marker
            id={arrow}
            viewBox="0 0 10 10"
            refX="7"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto-start-reverse"
          >
            <path d="M0 0L10 5L0 10z" fill="#20d9ff" />
          </marker>
        </defs>

        {/* Orbit rings. Rotating a dashed circle marches its dashes — motion
            from rotation alone, with no element ever leaving its track. */}
        <g className="brand-ring-a">
          <circle
            cx="240"
            cy="240"
            r="214"
            fill="none"
            stroke="#94a3b8"
            strokeOpacity="0.4"
            strokeWidth="1.5"
            strokeDasharray="2 10"
          />
          <circle cx="240" cy="26" r="3.5" fill="#4f7cff" opacity="0.7" />
          <circle cx="454" cy="240" r="3.5" fill="#4f7cff" opacity="0.7" />
          <circle cx="240" cy="454" r="3.5" fill="#4f7cff" opacity="0.7" />
          <circle cx="26" cy="240" r="3.5" fill="#4f7cff" opacity="0.7" />
        </g>
        <g className="brand-ring-b">
          <circle
            cx="240"
            cy="240"
            r="182"
            fill="none"
            stroke="#4f7cff"
            strokeOpacity="0.32"
            strokeWidth="1.5"
            strokeDasharray="1 8"
          />
        </g>

        {/* The plate. */}
        <rect
          x="116"
          y="116"
          width="248"
          height="248"
          rx="68"
          fill={`url(#${core})`}
          stroke={`url(#${edge})`}
          strokeWidth="3.5"
        />
        <ellipse cx="240" cy="168" rx="92" ry="32" fill="#ffffff" opacity="0.05" />

        {/* Chart grid. */}
        <g stroke="#ffffff" strokeOpacity="0.08" strokeWidth="1">
          <line x1="150" y1="200" x2="330" y2="200" />
          <line x1="150" y1="244" x2="330" y2="244" />
          <line x1="150" y1="288" x2="330" y2="288" />
        </g>

        {/* Soft glow the tallest bar stands in. */}
        <ellipse cx="317" cy="298" rx="44" ry="12" fill="#20d9ff" opacity="0.22" />

        {/* The audit bars, logo motif amplified. The dip in the middle keeps
            them reading as data rather than decoration. */}
        <g>
          {BARS.map((bar, index) => (
            <rect
              key={bar.x}
              className="brand-bar"
              style={{ "--i": index } as React.CSSProperties}
              x={bar.x}
              y={BASELINE - bar.h}
              width="26"
              height={bar.h}
              rx="8"
              fill={`url(#${bars})`}
            />
          ))}
        </g>

        {/* The climb: a dashed trajectory marching toward #1. */}
        <path
          className="brand-path"
          d="M158 330 C 200 318, 214 268, 252 250 S 300 190, 316 158"
          fill="none"
          stroke={`url(#${edge})`}
          strokeWidth="3"
          strokeLinecap="round"
          strokeDasharray="7 8"
          markerEnd={`url(#${arrow})`}
        />

        {/* Sparks where the trajectory lands. */}
        <g
          stroke="#20d9ff"
          strokeWidth="2.5"
          strokeLinecap="round"
          fill="none"
        >
          <path className="brand-spark" style={{ "--i": 0 } as React.CSSProperties} d="M346 114h12M352 108v12" />
          <path className="brand-spark" style={{ "--i": 1 } as React.CSSProperties} d="M374 158h10M379 153v10" />
          <path className="brand-spark" style={{ "--i": 2 } as React.CSSProperties} d="M322 92h9M326.5 87.5v9" />
        </g>

        {/* The search glass, orbiting the plate. Three nested groups because
            CSS animation transform *replaces* the SVG transform attribute:
            the outer group only ever rotates, the middle only ever positions,
            the inner only ever counter-rotates — so no animation clobbers a
            positioning transform. */}
        <g className="brand-orbit">
          <g transform="translate(240 40)">
            <g className="brand-glass-counter">
              <circle
                cx="0"
                cy="0"
                r="30"
                fill="#101c33"
                fillOpacity="0.78"
                stroke="#ffffff"
                strokeOpacity="0.92"
                strokeWidth="5"
              />
              <path
                d="M-12 -6 A 14 14 0 0 1 4 -13"
                fill="none"
                stroke="#ffffff"
                strokeOpacity="0.75"
                strokeWidth="4"
                strokeLinecap="round"
              />
              <line
                x1="22"
                y1="22"
                x2="40"
                y2="40"
                stroke="#ffffff"
                strokeOpacity="0.92"
                strokeWidth="8"
                strokeLinecap="round"
              />
            </g>
          </g>
        </g>
      </svg>

      <div className="brand-chip is-rank">
        <strong>#8 → #1</strong>
        <span>positions climbed</span>
      </div>
      <div className="brand-chip is-clicks">
        <strong>+clicks</strong>
        <span>recovered</span>
      </div>
    </div>
  );
}
