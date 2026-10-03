import { useId } from "react";
import type { CSSProperties } from "react";

/**
 * The Climb — the product's brand emblem.
 *
 * ## What it is
 *
 * A person, coffee in hand, watching the work climb: a navy glass monitor
 * carrying the audit bars (the logo's three bars, amplified to five), a
 * self-drawing health-score ring, a #8 → #1 rank pill and a recovery
 * sparkline — ringed by a precessing orbit ellipse, with a Search Console
 * pill docked nearby. Around them, an office corner going about its day: a
 * swaying snake plant, a rug, a stack of books, a wall clock with a live
 * second hand, and the occasional firework for the climbing rank. The human
 * is the point: somebody reads these reports over coffee, and the artwork
 * says who the product is for.
 *
 * ## What it is not
 *
 * Motif, not report. The score, the ranks and the sparkline use the
 * product's visual language but measure nothing: no axis, no site, no values
 * anyone could read as their own, in a composition — floating rings, a
 * seated figure — that no real report could be mistaken for. The whole scene
 * is aria-hidden decoration. That is why it carries no "Example" qualifier:
 * there is nothing on it to qualify.
 *
 * ## Reuse
 *
 * The same emblem seals the auth aside and the scan funnel in compact form
 * (figure, stand-ins and satellites off — at 150px they would be clutter,
 * not information; the monitor alone is the seal). One component, one SVG,
 * three sizes: the identity is the repetition.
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
  const shade = `bgShade${uid}`;
  const soft = `bgSoft${uid}`;

  return (
    <div
      className={`brand-graphic${compact ? " is-compact" : ""}`}
      aria-hidden="true"
    >
      {/* Cropped to the ink: the window keeps every rotation origin on the
          rings' centre, while trimming the transparent margin that used to
          leave the emblem floating small inside its own column. */}
      <svg className="brand-svg" viewBox="0 0 680 560" focusable="false">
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
          <linearGradient id={shade} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0.55" stopColor="#0b1226" stopOpacity="0" />
            <stop offset="1" stopColor="#0b1226" stopOpacity="0.3" />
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

        {/* Ambient glow the scene sits in. */}
        <ellipse cx="300" cy="290" rx="230" ry="195" fill={`url(#${glow})`} />

        {/* Orbit rings. Rotating the tilted ellipse precesses its plane — the
            whole track visibly wobbles rather than spinning in place. The
            tilt lives on an inner group: a CSS animation transform replaces
            the SVG transform attribute, so the group that tilts and the group
            that spins must not be the same group. */}
        <g className="brand-ring-a">
          <g transform="rotate(-18 300 280)">
            <ellipse
              cx="300"
              cy="280"
              rx="255"
              ry="160"
              fill="none"
              stroke="#94a3b8"
              strokeOpacity="0.42"
              strokeWidth="1.5"
              strokeDasharray="2 10"
            />
          </g>
        </g>
        <g className="brand-ring-b">
          <circle
            cx="300"
            cy="280"
            r="245"
            fill="none"
            stroke="#4f7cff"
            strokeOpacity="0.3"
            strokeWidth="1.5"
            strokeDasharray="1 9"
          />
          <circle cx="300" cy="35" r="3.5" fill="#4f7cff" opacity="0.75" />
          <circle cx="55" cy="280" r="3.5" fill="#4f7cff" opacity="0.75" />
        </g>

        {/* The monitor: stand, bezel and plate scale together about the
            composition centre so the bordered square dominates the column.
            Scaled extremes stay inside the cropped window; the stand base
            lands back on the ground line the shadows mark. */}
        <g transform="translate(300 258) scale(1.12) translate(-300 -280)">
          {/* Stand, drawn first so the bezel swallows its top. */}
          <g className="brand-stand">
            <rect x="268" y="440" width="24" height="44" fill="#94a3b8" />
            <rect x="204" y="480" width="152" height="16" rx="8" fill="#64748b" />
          </g>

          {/* Bezel. */}
          <rect
            x="92"
            y="112"
            width="376"
            height="336"
            rx="48"
            fill="#16263f"
          />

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
              width="90"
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
          <circle cx="280" cy="438" r="7" fill="#20d9ff" opacity="0.25" className="brand-ping" />
          <circle cx="280" cy="438" r="3" fill="#20d9ff" />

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

        {/* The office corner: a snake plant in a terracotta pot, two daisies
            for optimism. Leaves sway as one group, rooted at the soil line —
            the pot itself never moves, because pots do not sway and viewers
            notice when they do. */}
        <g className="brand-plant">
          <ellipse cx="78" cy="504" rx="42" ry="8" fill="#0f172a" opacity="0.08" />
          <path d="M50 444 L106 444 L97 502 L59 502 Z" fill="#c2703d" />
          <path d="M78 444 L106 444 L97 502 L78 502 Z" fill="#000000" opacity="0.12" />
          <rect x="46" y="436" width="64" height="13" rx="6.5" fill="#a85a2e" />
          <ellipse cx="78" cy="444" rx="24" ry="6" fill="#5b3a24" />
          <g className="brand-plant-sway">
            <path d="M78 442 C 72 410, 70 380, 74 350 C 78 380, 82 410, 82 442 Z" fill="#15803d" />
            <path d="M70 442 C 60 415, 52 390, 48 366 C 58 388, 66 415, 72 442 Z" fill="#15803d" />
            <path d="M86 442 C 96 415, 104 390, 108 366 C 98 388, 90 415, 84 442 Z" fill="#15803d" />
            <path d="M78 442 C 76 426, 75 412, 76 398 C 80 412, 81 426, 82 442 Z" fill="#166534" />
            <line x1="62" y1="420" x2="56" y2="384" stroke="#166534" strokeWidth="3" strokeLinecap="round" />
            <line x1="94" y1="420" x2="100" y2="388" stroke="#166534" strokeWidth="3" strokeLinecap="round" />
            <g>
              <circle cx="56" cy="380" r="4" fill="#ffffff" />
              <circle cx="63" cy="384" r="4" fill="#ffffff" />
              <circle cx="60" cy="391" r="4" fill="#ffffff" />
              <circle cx="53" cy="389" r="4" fill="#ffffff" />
              <circle cx="58" cy="385" r="3.5" fill="#b45309" />
            </g>
            <g>
              <circle cx="98" cy="384" r="4" fill="#ffffff" />
              <circle cx="105" cy="388" r="4" fill="#ffffff" />
              <circle cx="102" cy="395" r="4" fill="#ffffff" />
              <circle cx="95" cy="393" r="4" fill="#ffffff" />
              <circle cx="100" cy="389" r="3.5" fill="#b45309" />
            </g>
          </g>
        </g>

        {/* Rug and a small stack of books: the room reads as worked-in rather
            than staged. The rug sits under the chair; the books wait their turn. */}
        <ellipse className="brand-rug" cx="545" cy="500" rx="102" ry="15" fill="#dfe8ff" />
        <ellipse className="brand-rug" cx="545" cy="500" rx="74" ry="10" fill="#eef3ff" />
        <g className="brand-books">
          <rect x="600" y="478" width="56" height="18" rx="4" fill="#4f7cff" />
          <rect x="614" y="481" width="20" height="8" rx="2" fill="#ffffff" opacity="0.85" />
          <rect x="607" y="460" width="46" height="18" rx="4" fill="#8b5cf6" />
          <rect x="618" y="463" width="20" height="8" rx="2" fill="#ffffff" opacity="0.85" />
          <rect x="601" y="442" width="52" height="18" rx="4" fill="#20d9ff" />
          <rect x="611" y="445" width="20" height="8" rx="2" fill="#ffffff" opacity="0.85" />
        </g>

        {/* Wall clock. The second hand sweeps on the same 60-second loop as
            everything else slow on this page — one shared keyframe, not a new
            one. The hand rotates about the clock centre via an explicit
            origin: it is a line, so fill-box centring would orbit it wrongly. */}
        <g className="brand-clock">
          <circle cx="608" cy="88" r="27" fill="#ffffff" stroke="#cbd5e1" strokeWidth="3" />
          <line x1="608" y1="66" x2="608" y2="72" stroke="#64748b" strokeWidth="3" strokeLinecap="round" />
          <line x1="608" y1="104" x2="608" y2="110" stroke="#64748b" strokeWidth="3" strokeLinecap="round" />
          <line x1="586" y1="88" x2="592" y2="88" stroke="#64748b" strokeWidth="3" strokeLinecap="round" />
          <line x1="624" y1="88" x2="630" y2="88" stroke="#64748b" strokeWidth="3" strokeLinecap="round" />
          <line x1="608" y1="88" x2="608" y2="76" stroke="#0f172a" strokeWidth="4" strokeLinecap="round" />
          <line x1="608" y1="88" x2="618" y2="82" stroke="#0f172a" strokeWidth="3" strokeLinecap="round" />
          <line className="brand-clockhand" x1="608" y1="96" x2="608" y2="68" stroke="#20d9ff" strokeWidth="2" strokeLinecap="round" />
          <circle cx="608" cy="88" r="3" fill="#0f172a" />
        </g>

        {/* The reader: seated, facing the screen, coffee in hand. Chair first
            so the body sits in it; legs before torso so the thigh emerges
            from the hip rather than floating beside it. */}
        <g className="brand-human">
          <ellipse cx="280" cy="500" rx="100" ry="10" fill="#0f172a" opacity="0.08" />
          <ellipse cx="548" cy="498" rx="72" ry="9" fill="#0f172a" opacity="0.08" />
          <ellipse cx="447" cy="494" rx="26" ry="6" fill="#0f172a" opacity="0.08" />

          {/* Chair. */}
          <rect x="568" y="282" width="20" height="150" rx="10" fill="#cbd5e1" />
          <rect x="498" y="428" width="94" height="18" rx="9" fill="#cbd5e1" />
          <line x1="520" y1="446" x2="514" y2="496" stroke="#94a3b8" strokeWidth="6" strokeLinecap="round" />
          <line x1="572" y1="446" x2="578" y2="496" stroke="#94a3b8" strokeWidth="6" strokeLinecap="round" />

          {/* Legs: thigh out, calf down, shoe forward. */}
          <line x1="524" y1="404" x2="462" y2="404" stroke="#16263f" strokeWidth="26" strokeLinecap="round" />
          <circle cx="458" cy="404" r="13" fill="#16263f" />
          <line x1="455" y1="408" x2="455" y2="476" stroke="#16263f" strokeWidth="22" strokeLinecap="round" />
          {/* The far shoe peeks out behind the near one, a shade darker for depth. */}
          <rect x="438" y="480" width="34" height="14" rx="7" fill="#1e293b" />
          <rect x="430" y="476" width="36" height="16" rx="8" fill="#0f172a" />
          {/* The free hand rests on the thigh — nobody holds coffee with both
              hands while reading a report. */}
          <circle cx="494" cy="390" r="10" fill="#eec39e" />

          {/* Neck, then torso over it. */}
          <rect x="532" y="232" width="16" height="22" rx="7" fill="#eec39e" />
          <path
            d="M500 270 Q500 254 518 254 L558 254 Q574 254 574 270 L568 400 Q567 414 554 414 L520 414 Q507 414 506 400 Z"
            fill="#3560e8"
          />
          <path
            d="M500 270 Q500 254 518 254 L558 254 Q574 254 574 270 L568 400 Q567 414 554 414 L520 414 Q507 414 506 400 Z"
            fill={`url(#${shade})`}
          />
          <path
            d="M534 256 L541 267 L548 256"
            fill="none"
            stroke="#ffffff"
            strokeOpacity="0.9"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Head: hair mass, face, ear, brow, one eye, a nose that is barely
              there, an easy smile, and a hint of cheek — each one small, all
              of them together the difference between an icon and a person. */}
          <circle cx="540" cy="197" r="34" fill="#16263f" />
          <circle cx="566" cy="230" r="16" fill="#16263f" />
          <circle cx="540" cy="207" r="32" fill="#eec39e" />
          <path
            d="M509 196 Q540 178 571 196 L571 188 Q540 170 509 188 Z"
            fill="#16263f"
          />
          <circle cx="569" cy="210" r="6" fill="#dfa06f" />
          <line x1="513" y1="191" x2="531" y2="189" stroke="#16263f" strokeWidth="3" strokeLinecap="round" />
          <circle cx="522" cy="202" r="3.5" fill="#0f172a" />
          <path
            d="M517 207 l-2 5"
            fill="none"
            stroke="#d69a68"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <circle cx="534" cy="216" r="5" fill="#f0a080" opacity="0.45" />
          <path
            d="M513 223 Q523 230 533 223"
            fill="none"
            stroke="#0f172a"
            strokeWidth="2.5"
            strokeLinecap="round"
          />

          {/* Arm in sleeve, cyan cuff, hand, and the coffee it holds. */}
          <path
            d="M512 276 C 494 292, 482 310, 470 328"
            fill="none"
            stroke="#3560e8"
            strokeWidth="24"
            strokeLinecap="round"
          />
          <line
            x1="476"
            y1="312"
            x2="467"
            y2="325"
            stroke="#20d9ff"
            strokeWidth="24"
            strokeLinecap="round"
          />
          <circle cx="465" cy="331" r="11" fill="#eec39e" />
          <rect
            x="441"
            y="312"
            width="28"
            height="34"
            rx="7"
            fill="#ffffff"
            stroke="#cbd5e1"
            strokeWidth="2"
          />
          <ellipse cx="455" cy="317" rx="11" ry="4.5" fill="#b45309" />
          <path
            d="M469 320 a10 10 0 1 1 -2 15"
            fill="none"
            stroke="#cbd5e1"
            strokeWidth="3"
          />
          <path
            className="brand-steam"
            style={{ "--i": 0 } as CSSProperties}
            d="M449 296 C 443 282, 455 270, 449 256 C 445 246, 451 238, 449 228"
            fill="none"
            stroke="#94a3b8"
            strokeWidth="3"
            strokeLinecap="round"
          />
          <path
            className="brand-steam"
            style={{ "--i": 2 } as CSSProperties}
            d="M455 296 C 452 286, 458 278, 455 268"
            fill="none"
            stroke="#94a3b8"
            strokeWidth="3"
            strokeLinecap="round"
          />
          <path
            className="brand-steam"
            style={{ "--i": 1 } as CSSProperties}
            d="M461 296 C 457 284, 467 274, 462 262 C 459 252, 464 246, 462 238"
            fill="none"
            stroke="#94a3b8"
            strokeWidth="3"
            strokeLinecap="round"
          />
        </g>

        {/* Twinkles where the work lands. */}
        <g stroke="#20d9ff" strokeWidth="2.5" strokeLinecap="round" fill="none">
          <path className="brand-spark" style={{ "--i": 0 } as CSSProperties} d="M622 148h12M628 142v12" />
          <path className="brand-spark" style={{ "--i": 1 } as CSSProperties} d="M32 318h10M37 313v10" />
          <path className="brand-spark" style={{ "--i": 2 } as CSSProperties} d="M642 428h9M646.5 423.5v9" />
        </g>

        {/* Fireworks for the climbing rank: two bursts on a long shared loop,
            staggered so they never fire together. Each is visible for about
            a second of a nine-second cycle — a moment, not a state — which is
            what makes it a celebration rather than decoration. Staged like
            the real thing: a flash, rays that throw outward, then embers that
            fall and fade under gravity. Positioning lives on the outer group;
            the animated groups sit nested inside, because a CSS transform
            replaces the SVG transform attribute it would otherwise clobber. */}
        <g transform="translate(505 64)">
          <g className="brand-burst" style={{ "--i": 0 } as CSSProperties} opacity="0">
            <circle className="brand-flash" style={{ "--i": 0 } as CSSProperties} r="8" fill="none" stroke="#4f7cff" strokeWidth="3" />
            <g strokeWidth="4" strokeLinecap="round">
              <line x1="0" y1="-30" x2="0" y2="-13" stroke="#20d9ff" />
              <line x1="21" y1="-21" x2="12" y2="-12" stroke="#8b5cf6" />
              <line x1="30" y1="0" x2="13" y2="0" stroke="#4f7cff" />
              <line x1="20" y1="20" x2="11" y2="11" stroke="#20d9ff" />
              <line x1="0" y1="28" x2="0" y2="13" stroke="#8b5cf6" />
              <line x1="-20" y1="20" x2="-11" y2="11" stroke="#4f7cff" />
              <line x1="-30" y1="0" x2="-13" y2="0" stroke="#20d9ff" />
              <line x1="-21" y1="-21" x2="-12" y2="-12" stroke="#8b5cf6" />
            </g>
            <g>
              <circle className="brand-fall" style={{ "--i": 0, "--tx": "14px", "--ty": "-4px" } as CSSProperties} cx="16" cy="2" r="2.5" fill="#20d9ff" />
              <circle className="brand-fall" style={{ "--i": 0, "--tx": "-14px", "--ty": "-2px" } as CSSProperties} cx="-16" cy="4" r="2.5" fill="#8b5cf6" />
              <circle className="brand-fall" style={{ "--i": 0, "--tx": "8px", "--ty": "-12px" } as CSSProperties} cx="8" cy="-14" r="2.5" fill="#4f7cff" />
              <circle className="brand-fall" style={{ "--i": 0, "--tx": "-8px", "--ty": "-11px" } as CSSProperties} cx="-9" cy="-13" r="2.5" fill="#20d9ff" />
              <circle className="brand-fall" style={{ "--i": 0, "--tx": "4px", "--ty": "6px" } as CSSProperties} cx="5" cy="15" r="2.5" fill="#8b5cf6" />
              <circle className="brand-fall" style={{ "--i": 0, "--tx": "-4px", "--ty": "8px" } as CSSProperties} cx="-6" cy="14" r="2.5" fill="#4f7cff" />
            </g>
            <circle r="4.5" fill="#4f7cff" />
          </g>
        </g>
        <g transform="translate(245 52)">
          <g transform="scale(0.7)">
            <g className="brand-burst" style={{ "--i": 1 } as CSSProperties} opacity="0">
              <circle className="brand-flash" style={{ "--i": 1 } as CSSProperties} r="8" fill="none" stroke="#8b5cf6" strokeWidth="3" />
              <g strokeWidth="4" strokeLinecap="round">
                <line x1="0" y1="-30" x2="0" y2="-13" stroke="#8b5cf6" />
                <line x1="21" y1="-21" x2="12" y2="-12" stroke="#20d9ff" />
                <line x1="30" y1="0" x2="13" y2="0" stroke="#8b5cf6" />
                <line x1="20" y1="20" x2="11" y2="11" stroke="#4f7cff" />
                <line x1="0" y1="28" x2="0" y2="13" stroke="#20d9ff" />
                <line x1="-20" y1="20" x2="-11" y2="11" stroke="#8b5cf6" />
                <line x1="-30" y1="0" x2="-13" y2="0" stroke="#4f7cff" />
                <line x1="-21" y1="-21" x2="-12" y2="-12" stroke="#20d9ff" />
              </g>
              <g>
                <circle className="brand-fall" style={{ "--i": 1, "--tx": "12px", "--ty": "-6px" } as CSSProperties} cx="15" cy="0" r="2.5" fill="#8b5cf6" />
                <circle className="brand-fall" style={{ "--i": 1, "--tx": "-12px", "--ty": "-4px" } as CSSProperties} cx="-15" cy="2" r="2.5" fill="#20d9ff" />
                <circle className="brand-fall" style={{ "--i": 1, "--tx": "6px", "--ty": "-12px" } as CSSProperties} cx="7" cy="-13" r="2.5" fill="#4f7cff" />
                <circle className="brand-fall" style={{ "--i": 1, "--tx": "-6px", "--ty": "-10px" } as CSSProperties} cx="-8" cy="-12" r="2.5" fill="#8b5cf6" />
                <circle className="brand-fall" style={{ "--i": 1, "--tx": "3px", "--ty": "8px" } as CSSProperties} cx="4" cy="14" r="2.5" fill="#20d9ff" />
                <circle className="brand-fall" style={{ "--i": 1, "--tx": "-3px", "--ty": "10px" } as CSSProperties} cx="-5" cy="13" r="2.5" fill="#4f7cff" />
              </g>
              <circle r="4" fill="#8b5cf6" />
            </g>
          </g>
        </g>

        {/* Docked Search Console pill. */}
        <g className="brand-sat brand-sat-b" filter={`url(#${soft})`}>
          <rect x="44" y="38" width="160" height="56" rx="17" fill="#ffffff" />
          <circle cx="70" cy="66" r="7" fill="#15803d" />
          <circle cx="70" cy="66" r="11" fill="#15803d" opacity="0.18" className="brand-ping" />
          <text x="84" y="63" fontSize="13.5" fontWeight="600" fill="#0f172a">
            Search Console
          </text>
          <text x="84" y="79" fontSize="10.5" letterSpacing="1" fill="#5b6b82">
            CONNECTED
          </text>
        </g>
      </svg>
    </div>
  );
}
