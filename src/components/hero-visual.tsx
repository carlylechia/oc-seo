import type { CSSProperties } from "react";
import { Icon } from "@/components/icon";
import { LogoMark } from "@/components/logo";

/**
 * The hero's product visual.
 *
 * ## Why this exists
 *
 * The old hero was three lines of text and two buttons. A visitor could not
 * tell what the product *did* from looking at it — only what it claimed to do.
 * This panel answers the question visually: it shows a site audit, three
 * findings, and each one carrying the two numbers that are the entire product
 * idea — how many clicks it could recover, and how long it takes.
 *
 * ## It is not a screenshot and not a real result
 *
 * Every figure here is illustrative and the panel says so, in the interface,
 * next to the figures. That is not a legal footnote: a hero that shows
 * "+134 potential clicks" with nothing qualifying it is making a performance
 * claim about the reader's own site, which the product does not and cannot
 * make. The label is part of the design, not an afterthought pasted on.
 *
 * ## Constructed from the design system, not drawn
 *
 * Same card, badge, type and colour tokens as the real dashboard. If the
 * product changes, this changes with it, because there is nothing here to fall
 * out of sync — no exported image, no separately-maintained artwork.
 *
 * Server component. All motion is CSS, so nothing ships to the browser for it.
 */

/** Illustrative findings. Deliberately not derived from any real crawl. */
const FINDINGS = [
  {
    issue: "Missing title tag",
    page: "/pricing",
    clicks: "+42",
    effort: "0.5h",
    tone: "critical",
  },
  {
    issue: "Click-through rate below position average",
    page: "/services",
    clicks: "+86",
    effort: "1.2h",
    tone: "high",
  },
  {
    issue: "One push from page one",
    page: "/blog/…",
    clicks: "+134",
    effort: "0.8h",
    tone: "low",
  },
] as const;

export function HeroVisual() {
  return (
    <div className="hero-visual" aria-hidden="true">
      {/* Decorative wash behind the panel. Suppressed with the rest of the
          atmosphere under prefers-reduced-motion. */}
      <span className="hero-visual-glow" />
      {/* Contour rings peeking out from behind the panel — the product's
          metaphor (a map of where to dig) drawn as decoration. */}
      <span className="hero-rings" />

      <div className="hero-panel">
        {/* The scanline: brand light travelling down the panel on a loop. */}
        <span className="hero-scan" />
        {/* ---- title bar -------------------------------------------- */}
        <div className="hero-panel-bar">
          <span className="hero-dots">
            <i />
            <i />
            <i />
          </span>
          <span className="hero-panel-title">
            <LogoMark size={16} />
            Site audit
          </span>
          <span className="hero-example-tag">Example</span>
        </div>

        {/* ---- score -------------------------------------------------- */}
        <div className="hero-score">
          <div className="hero-score-main">
            <span className="hero-score-value">94</span>
            <span className="hero-score-meta">
              <strong>Health score</strong>
              <span>10 pages · 40+ checks</span>
            </span>
          </div>

          <div className="hero-meter" role="presentation">
            <span className="hero-meter-fill" />
          </div>
        </div>

        {/* ---- findings ---------------------------------------------- */}
        <ul className="hero-findings">
          {FINDINGS.map((finding, index) => (
            <li
              key={finding.issue}
              className={`hero-finding hero-finding-${finding.tone}`}
              // Stagger index is data, not decoration: it is handed to CSS as a
              // custom property so the delay lives with the animation rather
              // than being retyped for each row.
              style={{ "--i": index } as CSSProperties}
            >
              <span className="hero-finding-icon">
                <Icon name={index === 2 ? "striking" : index === 1 ? "clicks" : "audit"} size={15} />
              </span>

              <span className="hero-finding-body">
                <span className="hero-finding-issue">{finding.issue}</span>
                <span className="hero-finding-page">{finding.page}</span>
              </span>

              <span className="hero-finding-nums">
                <strong className="hero-finding-clicks">{finding.clicks}</strong>
                <span className="hero-finding-unit">clicks/mo</span>
                <span className="hero-finding-effort">{finding.effort} fix</span>
              </span>
            </li>
          ))}
        </ul>

        {/* ---- the signature line ------------------------------------ */}
        <div className="hero-verdict">
          <span className="hero-verdict-chip hero-verdict-chip-on">
            <Icon name="arrow-up" size={13} />
            High value
          </span>
          <span className="hero-verdict-chip">
            <Icon name="clock" size={13} />
            Low effort
          </span>
          <span className="hero-verdict-rate">
            <strong>261</strong> clicks recovered / hour
          </span>
        </div>
      </div>

      {/* A second, smaller card floating alongside — reads as depth rather
          than as a second thing to read. */}
      <div className="hero-float">
        <span className="hero-float-icon">
          <Icon name="prioritise" size={15} />
        </span>
        <span className="hero-float-text">
          <strong>Ranked by return</strong>
          <span>clicks ÷ hours</span>
        </span>
      </div>
    </div>
  );
}
