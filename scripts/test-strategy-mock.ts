/**
 * Verifies the AI strategy path end-to-end against a mock OpenAI response.
 *
 * Run: npx tsx scripts/test-strategy-mock.ts
 *
 * Two things are being checked, and they are the reason this file exists:
 *  1. A well-formed model response is parsed into briefs.
 *  2. A URL the model invented (https://ghost.com/fake-page) is stripped,
 *     because a client acting on an invented URL loses trust in the whole tool.
 *
 * Set OPENAI_API_KEY and use `npm run strategy` for a live call instead.
 */

import { readFileSync } from "node:fs";
import { normaliseGscExport } from "../src/lib/intel/gsc";
import { findOpportunities } from "../src/lib/intel/opportunities";
import { generateStrategy } from "../src/lib/intel/strategy";

const ORIGIN = "https://techiadigital.com";

async function main() {
  const csv = readFileSync(new URL("../data/sample-gsc.csv", import.meta.url), "utf8");
  const rows = normaliseGscExport(csv, ORIGIN);
  const opportunities = findOpportunities(rows);

  const mock = async (): Promise<Response> =>
    new Response(
      JSON.stringify({
        output: [
          {
            content: [
              {
                type: "output_text",
                text: JSON.stringify({
                  summary: "Three title rewrites are worth more than any new content.",
                  briefs: [
                    {
                      headline: "Rewrite the title on /services/web-redesign",
                      change: 'Lead with the price range and the word "cost", which the query already contains.',
                      impact: "Recovers roughly 687 clicks/month at current impressions.",
                      effort: "QUICK_WIN",
                      urls: [`${ORIGIN}/services/web-redesign`],
                      confidence: 80,
                      assumptions: ["No seasonality change in this query"],
                    },
                    {
                      headline: "Rewrite the title on /services/web-design",
                      change: "Include the location term explicitly.",
                      impact: "Recovers roughly 463 clicks/month.",
                      effort: "QUICK_WIN",
                      // Deliberately includes a URL that was never observed.
                      urls: [`${ORIGIN}/services/web-design`, "https://ghost.com/fake-page"],
                      confidence: 75,
                      assumptions: [],
                    },
                  ],
                  declined: [
                    {
                      recommendation: "Build a backlink campaign",
                      reason: "No link data available; on-page fixes have far better return and cost nothing.",
                    },
                  ],
                  dataGaps: [
                    "No conversion data, so we cannot tell whether these clicks are commercially valuable.",
                  ],
                }),
              },
            ],
          },
        ],
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );

  const report = await generateStrategy({
    opportunities,
    origin: ORIGIN,
    businessContext: "We build websites for SMEs in the UK, France and Germany.",
    fetchImpl: mock,
    apiKey: "test-key",
  });

  console.log("SUMMARY:", report.summary, "\n");

  for (const brief of report.briefs) {
    console.log(`[${brief.effort}] ${brief.headline} (confidence ${brief.confidence}%)`);
    console.log(`  change: ${brief.change}`);
    console.log(`  urls:   ${brief.urls.join(", ")}`);
    for (const assumption of brief.assumptions) {
      console.log(`  caveat: ${assumption}`);
    }
    console.log("");
  }

  console.log("DECLINED:", report.declined[0]?.recommendation);
  console.log("DATA GAP:", report.dataGaps[0]);

  const invented = report.briefs
    .flatMap((brief) => brief.urls)
    .filter((url) => url.startsWith("https://ghost.com"));

  if (invented.length === 0) {
    console.log("\nPASS: hallucinated URL was stripped from the briefs.");
    return;
  }

  console.error(`\nFAIL: hallucinated URL survived: ${invented.join(", ")}`);
  process.exit(1);
}

main().catch((error: unknown) => {
  console.error("Mock strategy run failed:", error);
  process.exit(1);
});