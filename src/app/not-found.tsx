import Link from "next/link";
import type { Metadata } from "next";

/**
 * 404.
 *
 * Sits at the app root so it catches everything. It offers the two routes a
 * lost visitor plausibly wants rather than a bare error code — a dead end is
 * where a visitor leaves for good.
 *
 * The styles use the marketing classes rather than app ones because the root
 * layout renders outside both shells; the token values are shared.
 */
export const metadata: Metadata = {
  title: "Page not found",
  robots: { index: false, follow: true },
};

export default function NotFound() {
  return (
    <main className="section cta-section">
      <div className="container container-narrow center">
        <p className="eyebrow" style={{ justifyContent: "center" }}>
          404
        </p>
        <h1 className="page-title">That page is not here</h1>
        <p className="section-lede">
          It may have moved. The two places worth going are below.
        </p>
        <div className="hero-actions" style={{ justifyContent: "center" }}>
          <Link href="/app" className="button button-lg">
            Run an audit
          </Link>
          <Link href="/" className="button button-ghost button-lg">
            Back to the homepage
          </Link>
        </div>
      </div>
    </main>
  );
}
