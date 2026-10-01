import type { Metadata } from "next";
import Link from "next/link";
import { TERMS } from "@/lib/legal/terms";
import { BRAND } from "@/lib/brand";

/**
 * Public legal pages.
 *
 * Google OAuth verification and any commercial sale require these to be served
 * from a real domain, not a markdown file in a repo. Rendering them as pages
 * gives us the URLs (`/legal/terms`, `/legal/privacy`) that can be pointed at.
 *
 * The content lives in TypeScript rather than markdown so both pages stay
 * consistent and typecheck.
 */

export const metadata: Metadata = {
  title: "Terms of Service",
  description: `Terms governing use of ${BRAND}.`,
  alternates: { canonical: "/legal/terms" },
};

export default function TermsPage() {
  return (
    <>
      <div className="workspace-head">
        <h2>Terms of Service</h2>
        <p className="muted small">
          <Link href="/legal/privacy">Privacy Policy</Link>
        </p>
      </div>
      <div className="card legal-doc">
        <p className="legal-updated">Last updated: {TERMS.lastUpdated}</p>

        {TERMS.sections.map((section) => (
          <section key={section.id} className="legal-section">
            <h3>{section.heading}</h3>
            {section.paragraphs.map((paragraph, index) => (
              <p key={`${section.id}-${index}`}>{paragraph}</p>
            ))}
            {section.bullets ? (
              <ul>
                {section.bullets.map((bullet) => (
                  <li key={bullet}>{bullet}</li>
                ))}
              </ul>
            ) : null}
          </section>
        ))}
      </div>
    </>
  );
}
