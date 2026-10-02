-- Competitor comparison.
--
-- The idea is deliberately narrow: crawl the competitors a client nominates and
-- compare them against that client's own crawl. Both sides are produced by the
-- same code on the same rules, so the comparison is apples-to-apples.
--
-- What this cannot do is discover who ranks for a query. That needs a SERP, and
-- Google does not publish one. `CompetitorSerp` below stores the paid result
-- when a provider is configured, and everything here works without it.

CREATE TABLE IF NOT EXISTS "Competitor" (
    "id"        TEXT NOT NULL,
    "siteId"    TEXT NOT NULL,
    "origin"    TEXT NOT NULL,
    "name"      TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Competitor_pkey" PRIMARY KEY ("id")
);

-- One competitor per (site, origin): adding the same competitor twice updates
-- it rather than producing two rows that drift apart.
CREATE UNIQUE INDEX IF NOT EXISTS "Competitor_siteId_origin_key"
  ON "Competitor"("siteId", "origin");

-- The dashboard lists competitors per site, so this is the hot path.
CREATE INDEX IF NOT EXISTS "Competitor_siteId_idx" ON "Competitor"("siteId");

-- A crawl of the competitor, summarised.
--
-- Only the aggregate is stored, not the full crawl, for two reasons: a full
-- Page/Issue tree per competitor would multiply storage by every client, and the
-- comparison only ever reads the summary. The raw crawl of the *client's own*
-- site is kept in full, because that one is theirs to inspect.
CREATE TABLE IF NOT EXISTS "CompetitorSnapshot" (
    "id"           TEXT NOT NULL,
    "competitorId" TEXT NOT NULL,
    "createdAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    "score"         INTEGER,
    "pagesCrawled"  INTEGER NOT NULL DEFAULT 0,
    "pagesFailed"   INTEGER NOT NULL DEFAULT 0,

    -- Topic phrases asserted by the competitor's titles and h1/h2, lowercased.
    -- The overlap against the client's own topics is the core signal.
    "topics" JSONB NOT NULL DEFAULT '[]'::jsonb,

    -- Rule code -> how many pages fired it. Lets us say "they have no structured
    -- data, you do" without either of us guessing.
    "issueCounts" JSONB NOT NULL DEFAULT '{}'::jsonb,

    CONSTRAINT "CompetitorSnapshot_pkey" PRIMARY KEY ("id")
);

-- The latest snapshot per competitor is read on every page load. Declared here
-- rather than beside "Competitor" above, because an index on a table that does
-- not exist yet fails the whole migration.
CREATE INDEX IF NOT EXISTS "CompetitorSnapshot_competitorId_createdAt_idx"
  ON "CompetitorSnapshot"("competitorId", "createdAt");

-- Paid SERP data, when a provider is configured.
--
-- Kept separate from the snapshot because it is a different question ("who ranks
-- for this query") answered by a different, paid, potentially unavailable source.
-- Everything must work when this table is empty.
CREATE TABLE IF NOT EXISTS "CompetitorSerp" (
    "id"         TEXT NOT NULL,
    "siteId"     TEXT NOT NULL,
    "query"      TEXT NOT NULL,
    "position"   INTEGER NOT NULL,
    "url"        TEXT,
    "title"      TEXT,
    "createdAt"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CompetitorSerp_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "CompetitorSerp_siteId_query_position_key"
  ON "CompetitorSerp"("siteId", "query", "position");
CREATE INDEX IF NOT EXISTS "CompetitorSerp_siteId_idx" ON "CompetitorSerp"("siteId");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'Competitor_siteId_fkey'
  ) THEN
    ALTER TABLE "Competitor"
      ADD CONSTRAINT "Competitor_siteId_fkey"
      FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'CompetitorSnapshot_competitorId_fkey'
  ) THEN
    ALTER TABLE "CompetitorSnapshot"
      ADD CONSTRAINT "CompetitorSnapshot_competitorId_fkey"
      FOREIGN KEY ("competitorId") REFERENCES "Competitor"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'CompetitorSerp_siteId_fkey'
  ) THEN
    ALTER TABLE "CompetitorSerp"
      ADD CONSTRAINT "CompetitorSerp_siteId_fkey"
      FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

COMMENT ON COLUMN "CompetitorSnapshot"."topics" IS
  'Lowercased topic phrases from titles and h1/h2. Overlap against the client''s own topics is the comparison signal.';
COMMENT ON TABLE "CompetitorSerp" IS
  'Paid SERP data. Optional — every feature works with this table empty.';
