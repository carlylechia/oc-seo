import type { CSSProperties } from "react";

/**
 * A small inline spinner for buttons and other controls. Uses the current
 * colour so it inherits the button's text colour, and respects reduced motion
 * by falling back to a static dot.
 */
export function Spinner({
  size = 14,
  className,
}: {
  size?: number;
  className?: string;
}) {
  return (
    <span
      className={`spinner${className ? ` ${className}` : ""}`}
      style={{ width: size, height: size } as CSSProperties}
      aria-hidden="true"
    />
  );
}
