import type { Metadata } from "next";
import { LegalPage } from "@/components/legal-page";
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
 * consistent and typecheck. Markup lives in `LegalPage` so both pages stay
 * accessible for the same reasons.
 */

export const metadata: Metadata = {
  title: "Terms of Service",
  description: `Terms governing use of ${BRAND}.`,
  alternates: { canonical: "/legal/terms" },
};

export default function TermsRoute() {
  return (
    <LegalPage
      title="Terms of Service"
      other={{ href: "/legal/privacy", label: "Privacy Policy" }}
      doc={TERMS}
    />
  );
}