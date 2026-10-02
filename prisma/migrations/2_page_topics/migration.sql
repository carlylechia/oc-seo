-- Persist the heading outline and JSON-LD types on Page.
--
-- Why: headings and structured types are extracted at crawl time and then
-- thrown away. Titles are a weak topic signal because they are written for
-- click-through and padded with the brand name; the h2s say what a page is
-- actually about. The keyword engine's tier 1 currently reads titles and
-- descriptions only because of this, not because of a design choice.
--
-- Both columns are nullable / defaulted, so this is additive and safe on a live
-- database that already holds crawls. `migrate diff` would produce the same
-- statements, written by hand so the intent is on the record.

-- Heading outline as jsonb: [{ level, text }] in document order.
--
-- jsonb rather than a pair of scalar columns because the level and its text have
-- to stay together — a level with no text, or a text with no level, is not a
-- heading and would be read as one.
--
-- IF NOT EXISTS because a migration that has been applied, reverted by hand, and
-- re-run must not fail on a column that is already there.
ALTER TABLE "Page"
  ADD COLUMN IF NOT EXISTS "headings" JSONB;

-- @type values from the page's JSON-LD, e.g. Service, FAQPage.
--
-- An array rather than a delimited string so the application can filter on it
-- ("find every Service page") without parsing text in application code.
ALTER TABLE "Page"
  ADD COLUMN IF NOT EXISTS "structuredTypes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

-- Reads the whole outline on every site page, and the type is filtered on in
-- query analysis. Neither needs an index: the read is a sequential scan over one
-- crawl's pages, which is hundreds of rows at most.
COMMENT ON COLUMN "Page"."headings" IS 'Heading outline in document order, as [{level, text}]. Topic signal for keyword extraction.';
COMMENT ON COLUMN "Page"."structuredTypes" IS 'JSON-LD @type values, lowercased and deduplicated at write time.';
