"use client";

import { useEffect, useLayoutEffect, useRef, type ElementType, type ReactNode } from "react";

/**
 * Scroll-reveal.
 *
 * ## The design constraint
 *
 * The page must be fully readable if this component never runs. So nothing is
 * hidden in CSS by default: `.reveal` is an inert hook, and the class that
 * actually hides the element (`armed`) is added here, at layout time, only when
 * two things are both true — JavaScript is executing, and the element is
 * somewhere the reader cannot currently see.
 *
 * That makes the failure modes one-sided in the right direction:
 *
 * | What goes wrong          | What you get              |
 * | ------------------------ | ------------------------- |
 * | No JavaScript            | Content, no animation     |
 * | Hydration fails          | Content, no animation     |
 * | No `IntersectionObserver`| Content, no animation     |
 * | Reduced motion requested | Content, no animation     |
 * | Nothing goes wrong       | Content, then animation   |
 *
 * The failure mode of an animation is supposed to be "no animation". The usual
 * implementation — `opacity: 0` in CSS, removed by an observer — has a fourth
 * row where the failure is *no content*, silently, with no error, and it is
 * found by a reader rather than by a test.
 *
 * `useLayoutEffect`, not `useEffect`: it runs before the browser paints, so an
 * element never appears for a frame and then vanishes. For a below-fold element
 * that frame is off-screen anyway, but "never" is a better property than
 * "usually".
 *
 * No animation library. This is an `IntersectionObserver` and one class, which
 * is what the whole product's motion needs — a library would ship a timeline
 * engine, easing solvers and a plugin system to add `translateY` on scroll.
 */

interface RevealProps {
  children: ReactNode;
  /** Stagger position. 0 for the first element, 1 for the next, and so on. */
  i?: number;
  className?: string;
  as?: ElementType;
}

export function Reveal({
  children,
  i = 0,
  className = "",
  as: Tag = "div",
}: RevealProps) {
  const ref = useRef<HTMLElement | null>(null);
  // Read during layout, before paint. `useEffect` would be a frame late.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;

    // Someone who asked for less motion gets none, and gets it without a
    // hidden element ever existing in the first place.
    if (
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }

    if (typeof IntersectionObserver === "undefined") {
      return; // Never armed → visible. Correct, not a degraded state.
    }

    // Above the fold: leave it alone entirely. Revealing something the reader
    // is already looking at means it starts invisible and fades in for no
    // reason they asked for.
    const rect = el.getBoundingClientRect();
    if (rect.top < window.innerHeight * 0.92) return;

    el.classList.add("armed");

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.classList.add("is-in");
          // Once is enough. Keeping the observer would hold a reference to a
          // node that is never going to change again.
          observer.unobserve(entry.target);
        }
      },
      // `-6%` on the bottom: the element has to be properly in view, not
      // clipping the edge of the viewport, before it plays.
      { rootMargin: "0px 0px -6% 0px", threshold: 0.05 },
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <Tag
      ref={ref}
      className={`reveal ${className}`.trim()}
      // The stagger delay is data, so it is passed through as a custom property
      // rather than retyped in a stylesheet for every position.
      style={{ "--i": i } as React.CSSProperties}
    >
      {children}
    </Tag>
  );
}
