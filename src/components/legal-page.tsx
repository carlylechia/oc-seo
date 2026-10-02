import Link from "next/link";

/**
 * Shared renderer for the legal pages.
 *
 * Both `/legal/terms` and `/legal/privacy` render the same shape from a
 * `{ title, other, sections }` payload, and both previously got the heading
 * levels wrong in the same way:
 *
 * - the page title was an `<h2>`, so **neither legal page had an `<h1>` at all**;
 * - each section was an `<h3>`, skipping `<h2>` entirely.
 *
 * A document with no `h1` is a WCAG failure and loses the document outline in
 * every screen reader's heading list. Fixing it in one place rather than two is
 * the reason this component exists — the bug was duplicated precisely because
 * the markup was.
 *
 * The hierarchy is now `h1` (document) → `h2` (section), with no skipped levels.
 */

export type LegalSection = {
  id: string;
  heading: string;
  paragraphs: string[];
  bullets?: string[];
};

export type LegalDoc = {
  lastUpdated: string;
  sections: LegalSection[];
};

export function LegalPage({
  title,
  other,
  doc,
}: {
  /** Becomes the page's single `<h1>`. */
  title: string;
  /** Cross-link to the sibling policy. */
  other: { href: string; label: string };
  doc: LegalDoc;
}) {
  return (
    <>
      <div className="workspace-head">
        <h1>{title}</h1>
        <p className="muted small">
          <Link href={other.href}>{other.label}</Link>
        </p>
      </div>

      <div className="card legal-doc">
        <p className="legal-updated">Last updated: {doc.lastUpdated}</p>

        {doc.sections.map((section) => (
          <section key={section.id} className="legal-section">
            <h2>{section.heading}</h2>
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