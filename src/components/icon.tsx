import type { SVGProps } from "react";

/**
 * Icon system.
 *
 * Hand-drawn inline SVG rather than an icon package. Three reasons, in order of
 * weight:
 *
 * 1. **No dependency can be added reliably here.** Installing a package has
 *    timed out repeatedly on this network, and a half-installed dependency
 *    blocks the build. A component costs nothing to install.
 * 2. **A package brings thousands of glyphs to render none of them.** This
 *    product needs about two dozen, and drawing them means each one is drawn to
 *    the same grid as the rest rather than picked from a set that mixes
 *    geometric styles.
 * 3. **`currentColor` throughout**, so an icon inherits the colour of whatever
 *    it sits inside — muted by default, tinted when active — instead of needing
 *    a variant per state.
 *
 * ## The drawing rules
 *
 * One 24×24 viewBox, 1.75px stroke, round caps and joins, no fills. Every icon
 * is drawn inside a 20×20 live area so they optically align when they sit next
 * to each other in a list or a nav.
 *
 * Anything that carries meaning gets a `title` (rendered as `<title>`, so it
 * announces) or is marked `aria-hidden` when the adjacent text already says the
 * same thing. The default is hidden, because an unlabelled icon next to a label
 * is decoration — announcing it would just repeat the label.
 */

/** Every name the set knows. Kept as a union so a typo is a type error. */
export type IconName =
  // product / navigation
  | "dashboard"
  | "globe"
  | "audit"
  | "search-console"
  | "strategy"
  | "competitor"
  | "brief"
  | "settings"
  | "pricing"
  // the three-step workflow
  | "crawl"
  | "connect"
  | "prioritise"
  // detectors
  | "clicks"
  | "striking"
  | "cannibalise"
  | "zero-click"
  // security
  | "lock"
  | "eye-off"
  | "sliders"
  | "unlink"
  // interface
  | "check"
  | "close"
  | "chevron-right"
  | "chevron-down"
  | "arrow-right"
  | "arrow-up"
  | "plus"
  | "minus"
  | "menu"
  | "external"
  | "clock"
  | "card"
  | "sparkle"
  | "refresh"
  | "download"
  | "mail"
  | "copy"
  | "trash"
  | "search"
  | "bolt"
  | "shield"
  | "play"
  | "radar"
  // theme
  | "sun"
  | "moon";

/**
 * Path data only — the stroke presentation is shared, which is what keeps the
 * whole set visually consistent without repeating it twenty-eight times.
 *
 * Shapes are written as `d` strings so a caller never has to reason about the
 * geometry; if a glyph needs to change, it changes here.
 */
const PATHS: Record<IconName, string> = {
  // --- navigation -------------------------------------------------------
  dashboard: "M4 4h7v7H4zM13 4h7v4h-7zM13 10h7v10h-7zM4 13h7v7H4z",
  globe:
    "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM3.6 9h16.8M3.6 15h16.8M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18",
  audit: "M9 5h6a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM9.5 10h5M9.5 14h3M15.5 14l1.4 1.4L19.8 12",
  "search-console": "M4 19V11M9 19V6M14 19v-5M19 19V9M3 21h18",
  strategy: "M4 7h9M4 12h6M4 17h4M15.5 6.5l2.5 2.5-4.6 4.6-3 .5.5-3z",
  competitor: "M12 4v16M7 8H4v8h3M17 8h3v8h-3M7 12h2M15 12h2",
  brief: "M7 3h7l4 4v14H7zM14 3v4h4M10 12h6M10 16h4",
  settings:
    "M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4ZM19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-2.87 1.2V21a2 2 0 1 1-4 0v-.1A1.7 1.7 0 0 0 7.9 19.4a1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 3.5 15H3a2 2 0 1 1 0-4h.1A1.7 1.7 0 0 0 4.6 7.9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 3.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 2.87 1.2 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 20.5 9H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z",
  pricing: "M12 3v18M8.5 7.5c0-1.4 1.6-2.5 3.5-2.5s3.5 1.1 3.5 2.5-1.6 2.5-3.5 2.5-3.5 1.1-3.5 2.5S10.1 15 12 15s3.5-1.1 3.5-2.5",

  // --- workflow ---------------------------------------------------------
  crawl: "M12 20a8 8 0 0 0 0-16M12 20a8 8 0 0 1 0-16M12 16a4 4 0 0 0 0-8M12 16a4 4 0 0 1 0-8M12 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z",
  connect: "M9.5 14.5 6.8 17.2a3.6 3.6 0 0 1-5.1-5.1L4.4 9.4a3.6 3.6 0 0 1 5.1 0M14.5 9.5l2.7-2.7a3.6 3.6 0 0 1 5.1 5.1l-2.7 2.7a3.6 3.6 0 0 1-5.1 0M8.5 15.5l7-7",
  prioritise: "M4 6h11M4 12h8M4 18h5M17 5.5l2 2 3.5-3.5M15 18h7M15 12h5",

  // --- detectors --------------------------------------------------------
  clicks: "M4 17l4.5-5 3.5 3.5L20 7M20 7h-5M20 7v5",
  striking: "M4 18V6M4 18h16M8 15V9M12 15v-3M16 15v-6M20 15V4",
  cannibalise: "M8 5v14M16 5v14M8 9h4M12 15h4M11 12h2M11 6.5 8 9l3 2.5M13 17.5 16 15l-3-2.5",
  "zero-click": "M4 19h16M6 15.5l3.5-4 3 2.5L19 7M19 7h-4.5M19 7v4.5",

  // --- security ---------------------------------------------------------
  lock: "M7 10V8a5 5 0 0 1 10 0v2M6 10h12a1.5 1.5 0 0 1 1.5 1.5v7A1.5 1.5 0 0 1 18 20H6a1.5 1.5 0 0 1-1.5-1.5v-7A1.5 1.5 0 0 1 7 10ZM12 14v2.5",
  "eye-off":
    "M3 3l18 18M10.6 6.3A9.6 9.6 0 0 1 12 6.2c5 0 9 5.8 9 5.8a17 17 0 0 1-3 3.5M6.4 8.1A17.4 17.4 0 0 0 3 12s4 5.8 9 5.8a9.4 9.4 0 0 0 3.7-.75M9.9 10.1a3 3 0 0 0 4.1 4.2",
  sliders: "M4 7h10M18 7h2M4 17h4M12 17h8M16 4.5v5M8 14.5v5",
  unlink: "M9.5 14.5 6.8 17.2a3.6 3.6 0 0 1-5.1-5.1L4.4 9.4M14.5 9.5l2.7-2.7a3.6 3.6 0 0 1 5.1 5.1l-2.7 2.7M4 4l16 16",

  // --- interface --------------------------------------------------------
  check: "M4.5 12.5l5 5L19.5 7",
  close: "M6 6l12 12M18 6L6 18",
  "chevron-right": "M9.5 5.5l6.5 6.5-6.5 6.5",
  "chevron-down": "M5.5 9.5 12 16l6.5-6.5",
  "arrow-right": "M4 12h15M13 6l6 6-6 6",
  "arrow-up": "M12 20V5M6 11l6-6 6 6",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  menu: "M4 7h16M4 12h16M4 17h16",
  external: "M14 4h6v6M20 4l-8.5 8.5M18 14v5a1.5 1.5 0 0 1-1.5 1.5H5.5A1.5 1.5 0 0 1 4 19V8a1.5 1.5 0 0 1 1.5-1.5H10",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 7v5.3l3.3 2",
  // A card, for "no card required". Drawn as the object rather than as a
  // cross-out over it: the promise is the absence of a barrier, not the
  // cancellation of one, and a struck-through card reads as "we do not take
  // payment", which is not the claim.
  card: "M4 6h16a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2ZM2 10.5h20M5.5 15h4",
  sparkle: "M12 3.5l1.9 4.6 4.6 1.9-4.6 1.9L12 16.5l-1.9-4.6L5.5 10l4.6-1.9L12 3.5ZM18.5 16l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8.8-2Z",

  // A circular arrow: the universal "do it again" for a rerun.
  refresh: "M20 11.5a8 8 0 1 0-2.4 5.9M20 4.5v7h-7",
  download: "M12 4v11M7 10.5l5 5 5-5M5 20h14",
  mail: "M3 6.5h18v11H3zM3.5 7.5 12 13.5l8.5-6",
  // Two offset leaves: copy, not a window.
  copy: "M8.5 8.5h11v12h-11zM15.5 8.5V4h-11v12h4",
  trash: "M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13M10.5 11v5.5M13.5 11v5.5",
  search: "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16ZM21 21l-4.3-4.3",
  bolt: "M13 2.5 5 14h6l-1 7.5L18 10h-6z",
  shield: "M12 3l7 3v6c0 4.6-3 7.6-7 9-4-1.4-7-4.4-7-9V6z",
  play: "M8 5.5v13l11-6.5z",
  radar: "M12 3.5a8.5 8.5 0 1 0 8.5 8.5M12 7.5a4.5 4.5 0 1 0 4.5 4.5M12 12l6.5-6.5M12 12h.01",

  // --- theme ------------------------------------------------------------
  sun: "M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7ZM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4",
  moon: "M20.5 14.3A8.5 8.5 0 0 1 9.7 3.5a8.5 8.5 0 1 0 10.8 10.8Z",
};

export interface IconProps extends Omit<SVGProps<SVGSVGElement>, "name"> {
  name: IconName;
  /** Rendered size in px. 18 is the default: it sits on a 15px label. */
  size?: number;
  /**
   * Accessible name. Omit it when visible text already says the same thing —
   * which is the normal case — and the icon is `aria-hidden` instead of
   * announcing a second copy of the label.
   */
  title?: string;
  strokeWidth?: number;
}

export function Icon({
  name,
  size = 18,
  title,
  strokeWidth = 1.75,
  ...rest
}: IconProps) {
  const labelled = typeof title === "string" && title.length > 0;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      role={labelled ? "img" : undefined}
      aria-hidden={labelled ? undefined : true}
      aria-label={labelled ? title : undefined}
      focusable="false"
      {...rest}
    >
      {labelled ? <title>{title}</title> : null}
      <path d={PATHS[name]} />
    </svg>
  );
}

/** Names in one place, for a test that asserts the set stays complete. */
export const ICON_NAMES = Object.keys(PATHS) as IconName[];
