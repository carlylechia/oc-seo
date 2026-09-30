import { z } from "zod";
import {
  buildPrompt,
  normaliseReport,
  extractOutputText,
  MAX_BRIEFS,
  type StrategicReport,
} from "./report";
import type { Opportunity } from "./opportunities";

/**
 * Strategy generation via OpenAI.
 *
 * `buildPrompt` and `normaliseReport` (in ./report) are pure and tested; this
 * file only does I/O. That keeps the parts that decide what we are willing to
 * say separate from the parts that talk to a network.
 */

const MODEL = process.env.OPENAI_STRATEGY_MODEL ?? "gpt-4o";

export const StrategicResponseSchema = z.object({
  summary: z.string(),
  briefs: z.array(
    z.object({
      headline: z.string(),
      change: z.string(),
      impact: z.string(),
      effort: z.enum(["QUICK_WIN", "MODERATE", "STRATEGIC"]),
      urls: z.array(z.string()),
      confidence: z.number().min(0).max(100),
      assumptions: z.array(z.string()),
    }),
  ),
  declined: z.array(z.object({ recommendation: z.string(), reason: z.string() })),
  dataGaps: z.array(z.string()),
});

/** Shapes accepted by the Responses API for structured output. */
const JSON_SCHEMA = {
  name: "seo_strategy",
  strict: true,
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["summary", "briefs", "declined", "dataGaps"],
    properties: {
      summary: { type: "string" },
      briefs: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["headline", "change", "impact", "effort", "urls", "confidence", "assumptions"],
          properties: {
            headline: { type: "string" },
            change: { type: "string" },
            impact: { type: "string" },
            effort: { type: "string", enum: ["QUICK_WIN", "MODERATE", "STRATEGIC"] },
            urls: { type: "array", items: { type: "string" } },
            confidence: { type: "number" },
            assumptions: { type: "array", items: { type: "string" } },
          },
        },
      },
      declined: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["recommendation", "reason"],
          properties: {
            recommendation: { type: "string" },
            reason: { type: "string" },
          },
        },
      },
      dataGaps: { type: "array", items: { type: "string" } },
    },
  },
} as const;

export interface GenerateOptions {
  opportunities: Opportunity[];
  origin: string;
  /** What the business sells, and who it sells to. Sharpens every recommendation. */
  businessContext?: string;
  /** Injected for tests. */
  fetchImpl?: typeof fetch;
  apiKey?: string;
}

export class MissingApiKeyError extends Error {
  constructor() {
    super("OPENAI_API_KEY is not set.");
    this.name = "MissingApiKeyError";
  }
}

/**
 * Turn ranked opportunities into a prioritised action plan.
 *
 * Throws rather than returning a partial result: a strategy report with half
 * the briefs silently missing is more dangerous than an error, because it
 * looks complete.
 */
export async function generateStrategy(
  options: GenerateOptions,
): Promise<StrategicReport> {
  const apiKey = options.apiKey ?? process.env.OPENAI_API_KEY;
  if (!apiKey) throw new MissingApiKeyError();

  const fetchImpl = options.fetchImpl ?? fetch;
  const prompt = buildPrompt(options.opportunities, {
    origin: options.origin,
    businessContext: options.businessContext,
  });

  const response = await fetchImpl("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: {
      authorization: `Bearer ${apiKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: MODEL,
      input: prompt,
      text: {
        format: {
          type: "json_schema",
          name: JSON_SCHEMA.name,
          strict: JSON_SCHEMA.strict,
          schema: JSON_SCHEMA.schema,
        },
      },
      // Reasoning effort is tuned for analysis quality over latency. This runs
      // on a schedule or on demand, not per page view.
      reasoning: { effort: "medium" },
    }),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(
      `OpenAI request failed (${response.status}). ${detail.slice(0, 400)}`,
    );
  }

  const payload: unknown = await response.json();
  const content = extractOutputText(payload);

  const parsedJson = JSON.parse(content) as unknown;

  // Only URLs we actually observed may appear. Anything else is a hallucination.
  const allowedUrls = new Set(
    options.opportunities.flatMap((opportunity) => opportunity.pages),
  );

  return normaliseReport(parsedJson, allowedUrls);
}

export { MAX_BRIEFS };