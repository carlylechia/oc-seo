import type { Metadata } from "next";
import { LegalPage } from "@/components/legal-page";
import { PRIVACY } from "@/lib/legal/privacy";
import { BRAND } from "@/lib/brand";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: `What data ${BRAND} collects, why, and who else can see it.`,
  alternates: { canonical: "/legal/privacy" },
};

export default function PrivacyRoute() {
  return (
    <LegalPage
      title="Privacy Policy"
      other={{ href: "/legal/terms", label: "Terms of Service" }}
      doc={PRIVACY}
    />
  );
}