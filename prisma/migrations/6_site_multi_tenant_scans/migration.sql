-- Allow many accounts to audit the same website.
--
-- `Site.origin` was globally unique, so the platform held exactly one row per
-- domain. A second account auditing a domain another account already held
-- collided with that row, and `/api/audits` responded 409:
--
--   "That site is already registered to another account. Each account audits
--    its own sites."
--
-- That refusal was wrong for a tool sold to agencies. Two agencies auditing the
-- same client's domain is ordinary work — often the entire reason to buy a
-- second opinion — and telling one of them they may not look at a site they were
-- explicitly asked to audit is a non-starter.
--
-- The refusal was also wrong about the risk it implied. What actually needs
-- protecting is each account's Search Console data, tokens, consent and audit
-- *history*, because that is a agency's clients' confidential commercial
-- information. The crawl output of a public web page is not confidential — both
-- agencies can fetch it themselves. So the fix is to give every account its own
-- `Site` row for the same origin and share nothing.
--
-- Uniqueness therefore moves from `origin` to `(origin, ownerId)`.
--
-- On the NULL semantics: Postgres treats NULLs as distinct inside a unique
-- index, so `ownerId IS NULL` rows are NOT covered by the composite constraint.
-- That is deliberate and load-bearing. Anonymous free scans create an unowned
-- row each time rather than reusing one, so two strangers who both scan
-- example.com cannot end up racing to own the same row. `resolveSiteForScan`
-- relies on exactly this.

-- DropIndex
DROP INDEX "Site_origin_key";

-- DropIndex
-- Redundant once the (ownerId, createdAt) index below exists: a composite index
-- is usable for any query that only constrains its leading column.
DROP INDEX "Site_ownerId_idx";

-- CreateIndex
-- The dashboard's hot path is "my sites, newest first", so the sort column
-- belongs in the index rather than being applied afterwards.
CREATE INDEX "Site_ownerId_createdAt_idx" ON "Site"("ownerId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Site_origin_ownerId_key" ON "Site"("origin", "ownerId");