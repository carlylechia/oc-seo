import type { Metadata } from "next";
import Link from "next/link";
import { PRIVACY } from "@/lib/legal/privacy";
import { BRAND } from "@/lib/brand";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: `What data ${BRAND} collects, why, and who else can see it.`,
  alternates: { canonical: "/legal/privacy" },
};

export default function PrivacyPage() {
  return (
    <>
      <div className="workspace-head">
        <h2>Privacy Policy</h2>
        <p className="muted small">
          <Link href="/legal/terms">Terms of Service</Link>
        </p>
      </div>

      <div className="card legal-doc">
        <p className="legal-updated">Last updated: {PRIVACY.lastUpdated}</p>

        {PRIVACY.sections.map((section) => (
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
