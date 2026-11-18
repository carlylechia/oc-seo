-- Remember each site's crawl budget between audits.
--
-- Audits used to take a fixed 25 pages whenever the caller did not pass a
-- number. That is enough for the home page, the navigation and a handful of
-- landing pages, and nothing else, so every rerun re-crawled the same shallow
-- slice of the site regardless of what the person had asked for last time.
--
-- The page count belongs to the site: set it once (say 100 for a store with a
-- large catalogue), rerun whenever you like, and the budget is still there.
-- `maxPages` on an explicit request updates it; a plain rerun reads it.
--
-- 50 is the new fallback. It clears the template pages that make a technical
-- audit meaningful without turning a first look into a five-minute crawl.
-- Plan limits are enforced above this value, not by it.

ALTER TABLE "Site" ADD COLUMN "pageLimit" INTEGER NOT NULL DEFAULT 50;
