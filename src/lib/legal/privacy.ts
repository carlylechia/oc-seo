import type { LegalSection } from "./terms";

/**
 * Privacy Policy content.
 *
 * Section 3.2 is the one to read before selling this to anyone. Search Console
 * data is a client's commercial information, and when a strategy report is
 * generated it is sent to an AI provider. That has to be disclosed to the
 * client, not buried here.
 */
export const PRIVACY: { lastUpdated: string; sections: LegalSection[] } = {
  lastUpdated: "1 October 2026",
  sections: [
    {
      id: "summary",
      heading: "1. The short version",
      paragraphs: [
        "We tell you exactly what we store, why, and who else sees it. We do not sell your data. We do not use your clients' data to train anything. You can delete everything by disconnecting.",
      ],
    },
    {
      id: "collected",
      heading: "2. What we collect",
      paragraphs: [
        "Information you give us: name, email and billing details to operate your account; Google OAuth tokens so we can read performance data you have chosen to share; and the sites, keywords and reports you create.",
        "Search Console data read on your behalf: the search queries your site receives, the pages those queries land on, clicks, impressions, click-through rate, average position, and daily historical metrics.",
        "We request read-only access. We cannot modify, delete or alter anything in your Search Console property, and we never request write access.",
        "Website audit data: when you run an audit, our crawler fetches publicly available pages from the site you specify. This is the same data any visitor's browser receives. We do not attempt to access private areas and we respect robots.txt.",
        "Generated data: opportunity scores, health scores, recommendations and trend analysis are computed from the above and stored so you can compare over time.",
      ],
    },
    {
      id: "sharing",
      heading: "3. Who else sees your data",
      paragraphs: [
        "Sub-processors:",
        "Google (Search Console API) is the source of your search data. An AI provider receives page URLs, search queries and computed metrics to generate written recommendations. Our hosting provider processes application data to run the application. Our payment processor handles payment details.",
        "Each is bound by contract to process data only on our instructions.",
      ],
    },
    {
      id: "ai-processing",
      heading: "3.1 AI processing — important",
      paragraphs: [
        "When you generate a written strategy report, we send your page URLs, your search queries and their performance metrics, and our computed findings to our AI provider.",
        "This means your clients' commercial search data is processed by a third party. If you are an agency connecting your clients' Search Console accounts, you must inform your clients of this.",
        "We do not use this data to train models.",
        "You can generate all scores, rankings and findings without any AI involvement by leaving AI generation disabled. That is the default.",
      ],
    },
    {
      id: "legal",
      heading: "3.2 Legal disclosure",
      paragraphs: [
        "We will disclose data if legally required by a valid court order. We will tell you unless prohibited by law.",
      ],
    },
    {
      id: "retention",
      heading: "4. How long we keep it",
      paragraphs: [
        "Search Console performance data, OAuth tokens, audit reports and snapshots are kept until you disconnect. Billing records are kept for seven years to meet tax law.",
        "Disconnecting deletes your tokens and stored performance data.",
      ],
    },
    {
      id: "security",
      heading: "5. How we protect it",
      paragraphs: [
        "OAuth tokens are encrypted at rest using AES-256-GCM, so a database breach does not expose usable credentials. Secrets are never exposed to the browser or included in reports. All traffic is encrypted in transit, and only you can access your sites' data.",
        "If we ever suffer a breach that affects your data, we will notify you without undue delay.",
      ],
    },
    {
      id: "rights",
      heading: "6. Your rights (UK/EU GDPR)",
      paragraphs: [
        "You have the right to access your data, correct anything inaccurate, delete it (click Disconnect and it is gone), export it, object to processing, and take your data to another provider.",
        "To exercise any right, email privacy@techiadigital.com.",
        "You can also complain to the Information Commissioner's Office at ico.org.uk if you believe we have handled your data improperly.",
      ],
    },
    {
      id: "transfers",
      heading: "7. International transfers",
      paragraphs: [
        "Some providers process data outside the UK/EEA. Where they do, we rely on the relevant Standard Contractual Clauses or adequacy decisions.",
      ],
    },
    {
      id: "cookies",
      heading: "8. Cookies",
      paragraphs: [
        "We use a session cookie to keep you logged in and protect against cross-site request forgery. We do not use advertising or tracking cookies. Analytics, if added, will be cookie-free and IP-stripped.",
      ],
    },
    {
      id: "children",
      heading: "9. Children",
      paragraphs: ["The Service is a business tool and is not intended for anyone under 16."],
    },
    {
      id: "changes",
      heading: "10. Changes",
      paragraphs: [
        "We will update this policy and notify you of material changes by email at least 14 days before they take effect.",
      ],
    },
    {
      id: "contact",
      heading: "11. Contact",
      paragraphs: [
        "Techia Digital (trading name of the operator of Techia SEO) — privacy@techiadigital.com — techiadigital.com",
        "This policy describes what the software actually does. It has not been reviewed by a solicitor. Obtain legal review before trading commercially.",
      ],
    },
  ],
};