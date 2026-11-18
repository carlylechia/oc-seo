"use client";

import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";

/**
 * The score as a ring that fills to the score.
 *
 * The ring's `--ring-progress` custom property is registered in CSS, so the
 * browser can interpolate it; here it starts at 0 and eases to the real value
 * over ~900ms on mount (and again whenever the score changes, which is what
 * happens after a rerun: the same ring re-fills to the new number). The figure
 * in the middle counts up alongside it so the digits and the ring arrive
 * together — the number is not a static label watching a ring animate.
 *
 * Reduced motion gets the final state immediately: a counting number is
 * exactly the kind of continuous animation that preference exists to stop,
 * and the information (71 out of 100) is identical either way.
 */

const DURATION_MS = 900;

function easeOutQuint(t: number): number {
  return 1 - Math.pow(1 - t, 5);
}

/**
 * `scoreBand` speaks in good/warn/bad (the words shown to the reader); the ring
 * palette speaks in good/medium/critical. Mapping here keeps both vocabularies
 * honest without teaching the scoring library about CSS class names.
 */
function ringTone(tone: string): string {
  switch (tone) {
    case "warn":
      return "medium";
    case "bad":
      return "critical";
    default:
      return tone;
  }
}

export function ScoreRing({
  score,
  tone,
  size,
}: {
  score: number | null;
  /** Band tone from `scoreBand`, e.g. "good". Drives the ring colour. */
  tone: string;
  /** Rendered diameter in px. */
  size?: number;
}) {
  const target = Math.max(0, Math.min(100, score ?? 0));
  const [progress, setProgress] = useState(0);
  const frame = useRef<number | null>(null);

  useEffect(() => {
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (reduced || score === null) {
      setProgress(target);
      return;
    }

    const start = performance.now();
    const tick = (now: number) => {
      const elapsed = now - start;
      const t = Math.min(1, elapsed / DURATION_MS);
      setProgress(target * easeOutQuint(t));
      if (t < 1) frame.current = requestAnimationFrame(tick);
      else frame.current = null;
    };

    frame.current = requestAnimationFrame(tick);
    return () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      frame.current = null;
    };
  }, [score, target]);

  const style = {
    "--ring-progress": progress,
    ...(size
      ? { "--ring-size": `${size}px`, "--ring-thickness": `${Math.max(6, Math.round(size / 13))}px` }
      : {}),
  } as CSSProperties;

  const displayValue = Math.round(progress);

  return (
    <span className="ring-wrap">
      <span className={`ring tone-${ringTone(tone)}`} style={style} aria-hidden="true" />
      <span className="ring-centre">
        <span className="ring-value">{score === null ? "—" : displayValue}</span>
        <span className="ring-unit">score</span>
      </span>
    </span>
  );
}
