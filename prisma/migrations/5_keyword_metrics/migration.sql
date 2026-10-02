-- Paid keyword metrics.
--
-- Additive and guarded like every other migration here: this must run against a
-- populated database and an empty one without either failing.
--
-- The important property is that every numeric column is NULLABLE. A row with
-- nulls is the normal state for a deployment with no provider configured, and
-- "we did not measure this" must be distinguishable from "this is zero".

CREATE TABLE IF NOT EXISTS "KeywordMetric" (
    "id"          TEXT NOT NULL,
    "siteId"      TEXT NOT NULL,
    "phrase"      TEXT NOT NULL,
    "volume"      INTEGER,
    "competition" INTEGER,
    "cpc"         DOUBLE PRECISION,
    "provider"    TEXT NOT NULL,
    "fetchedAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "KeywordMetric_pkey" PRIMARY KEY ("id")
);

-- One row per phrase per site. Re-measuring updates in place rather than
-- accumulating a history nobody reads; the provider's figure only changes
-- monthly, and the previous value is not more useful than the current one.
CREATE UNIQUE INDEX IF NOT EXISTS "KeywordMetric_siteId_phrase_key"
  ON "KeywordMetric"("siteId", "phrase");

-- Re-measuring sweeps by age, so this is the hot path for that job.
CREATE INDEX IF NOT EXISTS "KeywordMetric_siteId_fetchedAt_idx"
  ON "KeywordMetric"("siteId", "fetchedAt");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'KeywordMetric_siteId_fkey'
  ) THEN
    ALTER TABLE "KeywordMetric"
      ADD CONSTRAINT "KeywordMetric_siteId_fkey"
      FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

COMMENT ON COLUMN "KeywordMetric"."volume" IS
  'Average monthly searches. NULL means not measured — never 0 for unknown.';
