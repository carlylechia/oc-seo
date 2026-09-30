import { z } from "zod";

/**
 * Re-validate a stored strategy report on read.
 *
 * Rows are written as JSONB and the shape is controlled by a schema, but the
 * report may have been written by an older version of the code. Parsing on read
 * means a schema change surfaces as one broken card rather than a crash deep in
 * the page.
 */
const BriefSchema = z.object({
  headline: z.string(),
  change: z.string(),
  impact: z.string(),
  effort: z.enum(["QUICK_WIN", "MODERATE", "STRATEGIC"]),
  urls: z.array(z.string()),
  confidence: z.number().min(0).max(100),
  assumptions: z.array(z.string()),
});

const DeclinedSchema = z.object({
  recommendation: z.string(),
  reason: z.string(),
});

export const StoredReportSchema = z.object({
  id: z.string(),
  summary: z.string(),
  briefs: z.array(BriefSchema),
  declined: z.array(DeclinedSchema),
  dataGaps: z.array(z.string()),
  opportunityCount: z.number().int().nonnegative(),
  model: z.string().nullable(),
  createdAt: z.coerce.date(),
});

export type StoredReport = z.infer<typeof StoredReportSchema>;

/** Parse a stored report, returning null if it cannot be understood. */
export function parseStoredReport(raw: unknown): StoredReport | null {
  if (typeof raw !== "object" || raw === null) return null;

  const row = raw as Record<string, unknown>;
  const parsed = StoredReportSchema.safeParse({
    id: row.id,
    summary: row.summary,
    briefs: row.briefs,
    declined: row.declined,
    dataGaps: row.dataGaps,
    opportunityCount: row.opportunityCount,
    model: row.model ?? null,
    createdAt: row.createdAt,
  });

  // A report we cannot parse is dropped rather than rendered half-broken; the
  // page still shows the computed opportunities, which need no model.
  return parsed.success ? parsed.data : null;
}
