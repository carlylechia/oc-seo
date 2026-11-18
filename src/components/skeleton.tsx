import type { ReactNode } from "react";

/**
 * One skeleton line.
 *
 * `.skeleton` carries the sweep itself, so this is only the shape: a title
 * line, a short line, or a block, matching what the route renders underneath.
 * Under reduced motion the CSS drops the sweep and leaves a flat tint, which is
 * what a shimmer is trying to say anyway.
 */
export function Skeleton({
  variant,
  children,
}: {
  variant?: "title" | "short" | "block";
  children?: ReactNode;
}) {
  const modifier =
    variant === "block" ? "skeleton-block" : variant ? `is-${variant}` : "";
  const className = ["skeleton", "skeleton-line", modifier]
    .filter(Boolean)
    .join(" ");
  return <span className={className}>{children}</span>;
}
