/**
 * Terms of Service content.
 *
 * Kept as structured data rather than markdown so it renders on a real page,
 * typechecks, and can be linked from anywhere (including an OAuth consent
 * screen) without a file server.
 *
 * Section 2 is the one that matters commercially: it states plainly that we do
 * not guarantee rankings. A tool whose whole pitch is "make your rankings go
 * up" needs that boundary in writing, and it needs it to be true.
 */

export interface LegalSection {
  id: string;
  heading: string;
  paragraphs: string[];
  bullets?: string[];
}

export const TERMS: { lastUpdated: string; sections: LegalSection[] } = {
  lastUpdated: "1 October 2026",
  sections: [
    {
      id: "service",
      heading: "1. What we actually provide",
      paragraphs: [
        "The Service is a diagnostic and advisory tool. It crawls public web pages and reports technical SEO issues, reads Search Console performance data you choose to connect, scores and ranks opportunities, and generates written recommendations using AI.",
        "It is not an agency, and we do not perform work on your behalf.",
      ],
    },
    {
      id: "no-guarantee",
      heading: "2. What we do not promise",
      paragraphs: [
        "We make no guarantee that following our recommendations will improve your search rankings. We do not control Google, its algorithms, your competitors, or your market. Ranking depends on content quality, competition, links and many other factors, most of which we cannot see.",
        "The scores and estimated click figures the Service produces are estimates derived from published industry benchmarks. They are not predictions and not promises. They exist to help you prioritise where to spend limited time, not to forecast outcomes.",
        "Backlink data: the Service does not provide backlink data or a backlink index. We do not sell, estimate, or imply otherwise. If you require backlink analysis you will need a separate provider.",
        "Accuracy: findings are derived from the public page source and from data you connect. We aim for accuracy but do not warrant that the Service is error-free or that every finding is correct. Where a figure is an estimate, we label it as one.",
      ],
    },
    {
      id: "acceptable-use",
      heading: "3. Appropriate use",
      paragraphs: ["You may not:"],
      bullets: [
        "Crawl a website you do not own or have permission to audit, in breach of that site's terms",
        "Attempt to access any private or authenticated resource",
        "Use the Service to send unsolicited bulk email or to harass anyone",
        "Attempt to gain unauthorised access to the Service or its infrastructure",
        "Resell or redistribute the Service without a written agreement",
        "Circumvent rate limits or security controls",
      ],
    },
    {
      id: "accounts",
      heading: "4. Your accounts and data",
      paragraphs: [
        "You are responsible for keeping your login credentials secure, for activity that occurs under your account, and for ensuring that anyone you give access to complies with these terms.",
        "You are responsible for ensuring that you have the right to connect and analyse any Search Console property you link, including any permission you have received from your own clients.",
      ],
    },
    {
      id: "client-data",
      heading: "5. Our clients' data",
      paragraphs: [
        "If you are an agency, you are the controller of your clients' data. We are a processor acting on your instructions.",
        "You are responsible for having a lawful basis for processing that data, for informing your clients — including about third-party AI processing (see our Privacy Policy, Section 3.2) — and for providing your clients with equivalent access and deletion rights.",
      ],
    },
    {
      id: "availability",
      heading: "6. Availability",
      paragraphs: [
        "The Service is provided on an \"as is\" and \"as available\" basis. We do not guarantee uptime, and scheduled maintenance or third-party API changes may interrupt it.",
        "We are not liable for suspension caused by exceeding third-party API quotas.",
      ],
    },
    {
      id: "payment",
      heading: "7. Payment and fees",
      paragraphs: [
        "If you subscribe, fees are billed in advance, monthly or annually. You may cancel at any time and access continues to the end of the paid period. We do not refund partial months except where required by law.",
        "Prices may change with 30 days' notice and are exclusive of VAT. The free tier is available without charge, with no guarantee of continued availability.",
      ],
    },
    {
      id: "ip",
      heading: "8. Intellectual property",
      paragraphs: [
        "We retain all rights in the Service, its code, design and trademarks. You retain all rights in your content and data.",
        "You grant us only the limited licence needed to operate the Service: to store, process and display your data back to you.",
      ],
    },
    {
      id: "confidentiality",
      heading: "9. Confidentiality",
      paragraphs: [
        "Each party will keep the other's confidential information confidential and use it only to perform these terms. This obligation survives termination by three years.",
      ],
    },
    {
      id: "liability",
      heading: "10. Liability",
      paragraphs: [
        "To the maximum extent permitted by law, our total liability in any 12-month period is limited to the amount you paid us in that period, and to zero for free-tier users.",
        "We are not liable for indirect or consequential loss, loss of profit, revenue or data, nor for losses arising from your reliance on estimated figures, including estimated click volumes.",
        "Nothing here limits liability for death, personal injury, or fraud. You are responsible for your SEO and business decisions: we provide information, you decide what to do with it.",
      ],
    },
    {
      id: "indemnity",
      heading: "11. Indemnity",
      paragraphs: [
        "You agree to indemnify us against claims arising from your use of the Service in breach of these terms, including any breach of Section 3.",
      ],
    },
    {
      id: "termination",
      heading: "12. Termination",
      paragraphs: [
        "Either party may terminate at any time. We may suspend or terminate immediately if you breach these terms, notably by using the Service to attack infrastructure or access data you are not authorised to access.",
        "On termination we delete your data within 30 days, except billing records we must retain by law.",
      ],
    },
    {
      id: "changes",
      heading: "13. Changes",
      paragraphs: [
        "We may update these terms. Material changes will be notified at least 14 days in advance, and continued use after that constitutes acceptance.",
      ],
    },
    {
      id: "law",
      heading: "14. Governing law",
      paragraphs: [
        "These terms are governed by the law of England and Wales, and the courts of England and Wales have exclusive jurisdiction.",
      ],
    },
    {
      id: "contact",
      heading: "15. Contact",
      paragraphs: [
        "teChia Digital Solutions (trading name of the operator of teChia SEO) — hello@techiadigital.com — techiadigital.com",
        "These terms describe how the software actually behaves. They have not been reviewed by a solicitor. Obtain legal review before trading commercially.",
      ],
    },
  ],
};