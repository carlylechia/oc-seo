import { z } from "zod";
import {
  buildPrompt,
  normaliseReport,
  extractOutputText,
  explainOpenAiError,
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

/**
 * Default model for strategy generation.
 *
 * Deliberately NOT gpt-4o, which was retired in June 2026 and also never
 * supported `reasoning.effort`. gpt-6.1-sol is the cost/capability balance
 * OpenAI recommends for work of this shape; gpt-6-luna is much cheaper if you
 * serve a lot of clients.
 */
const DEFAULT_MODEL = "gpt-6.1-sol";

/** Reasoning effort used when the model supports it. */
const DEFAULT_EFFORT = "medium";

/**
 * Model families that accept a `reasoning.effort` parameter.
 *
 * Sending it to a model that does not support it is a hard 400 from the API, not
 * a warning — so the capability is detected from the model name rather than
 * assumed. Matching is on the family prefix so it keeps working as new point
 * releases ship (gpt-6.2-sol, o5-preview, …).
 */
const REASONING_MODEL_PREFIXES = ["gpt-6", "gpt-5", "o1", "o3", "o4", "o5"];

export function supportsReasoningEffort(model: string): boolean {
  const normalised = model.trim().toLowerCase();

  // Match a family prefix only when it is followed by a real version boundary,
  // so `gpt-6.1-sol` matches but a hypothetical `gpt-60` does not.
  return REASONING_MODEL_PREFIXES.some((prefix) => {
    if (!normalised.startsWith(prefix)) return false;

    const next = normalised.charAt(prefix.length);
    // `o1`/`o3` are followed by a hyphen or are the whole name; `gpt-6` is
    // followed by a dot or hyphen. Anything else is a different model.
    if (next === "") return true;
    return next === "." || next === "-";
  });
}

/** The model generation actually calls. Single source of truth: the stored
    report must name the model that wrote it, not a different default. */
export const STRATEGY_MODEL = process.env.OPENAI_STRATEGY_MODEL ?? DEFAULT_MODEL;

const MODEL = STRATEGY_MODEL;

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

  const body: Record<string, unknown> = {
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
  };

  // Only sent to models that accept it. This runs on a schedule or on demand,
  // not per page view, so trading latency for analysis quality is worthwhile.
  if (supportsReasoningEffort(MODEL)) {
    body.reasoning = { effort: DEFAULT_EFFORT };
  }

  const response = await fetchImpl("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: {
      authorization: `Bearer ${apiKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
    // A hung provider must not hold a serverless function (and the user's
    // request) forever. Two minutes is generous for a single report; the
    // route's maxDuration sits above it.
    signal: AbortSignal.timeout(120_000),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`OpenAI request failed (${response.status}). ${explainOpenAiError(detail, MODEL)}`);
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