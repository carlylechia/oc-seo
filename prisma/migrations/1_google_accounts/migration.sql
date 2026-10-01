-- Google account refactor: one OAuth consent covering many properties.
--
-- This preserves existing connections. The generated schema diff drops
-- GscConnection outright, which would silently orphan every stored refresh
-- token and force each site to reconnect. So we copy the data into the new
-- two-table shape first, then let the structural changes apply.

-- 1. Create the new tables before touching the old one.
CREATE TABLE IF NOT EXISTS "GoogleAccount" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "refreshTokenEnc" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "scopes" TEXT,
    "connectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3),
    "lastError" TEXT,

    CONSTRAINT "GoogleAccount_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "PropertyAccess" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "propertyUrl" TEXT NOT NULL,
    "grantedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PropertyAccess_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "GoogleAccount_email_key" ON "GoogleAccount"("email");
CREATE INDEX IF NOT EXISTS "PropertyAccess_accountId_idx" ON "PropertyAccess"("accountId");
CREATE UNIQUE INDEX IF NOT EXISTS "PropertyAccess_siteId_key" ON "PropertyAccess"("siteId");
CREATE UNIQUE INDEX IF NOT EXISTS "PropertyAccess_accountId_propertyUrl_key" ON "PropertyAccess"("accountId", "propertyUrl");

-- 1b. Add the new Site columns before anything writes to them. 0_init put the
--     consent columns on GscConnection; this is what moves them onto Site, where
--     they belong. syncNote is brand new and starts NULL.
ALTER TABLE "Site" ADD COLUMN IF NOT EXISTS "aiConsentGranted" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Site" ADD COLUMN IF NOT EXISTS "aiConsentAt" TIMESTAMP(3);
ALTER TABLE "Site" ADD COLUMN IF NOT EXISTS "aiConsentBy" TEXT;
ALTER TABLE "Site" ADD COLUMN IF NOT EXISTS "syncNote" TEXT;

-- Steps 2-4 copy existing data. The block is guarded, because this migration has
-- to run in two situations: an existing local database that still has the old
-- GscConnection table, and a freshly provisioned production database that never
-- had it. An unguarded reference to GscConnection fails the whole migration on
-- the second case. On a fresh database this block is simply skipped.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'GscConnection') THEN

    -- 2. One Google account per distinct connecting email. A single login may
    --    have connected several properties; they all collapse into one account
    --    row, which is the whole point of the refactor.
    INSERT INTO "GoogleAccount" ("id", "email", "refreshTokenEnc", "expiresAt", "scopes", "connectedAt")
    SELECT
        md5('account:' || COALESCE("accountEmail", 'unknown@example.invalid')) AS id,
        COALESCE("accountEmail", 'unknown@example.invalid') AS email,
        -- Any one refresh token is enough: they belong to the same login.
        "refreshTokenEnc",
        "expiresAt",
        "scopes",
        "connectedAt"
    FROM "GscConnection"
    GROUP BY COALESCE("accountEmail", 'unknown@example.invalid'),
             "refreshTokenEnc", "expiresAt", "scopes", "connectedAt"
    ON CONFLICT ("email") DO NOTHING;

    -- 3. Link each previously-connected site to that account.
    INSERT INTO "PropertyAccess" ("id", "accountId", "siteId", "propertyUrl", "grantedAt")
    SELECT
        md5('prop:' || c."id") AS id,
        a."id" AS accountId,
        c."siteId",
        c."propertyUrl",
        c."connectedAt"
    FROM "GscConnection" c
    JOIN "GoogleAccount" a
      ON a."email" = COALESCE(c."accountEmail", 'unknown@example.invalid')
    ON CONFLICT ("siteId") DO NOTHING;

    -- 4. Move AI consent onto Site: consent is about a site's data rather than
    --    about whichever Google account happens to reach it.
    --
    --    syncNote is deliberately not copied. It is new on Site, and the old
    --    table's only free-text column was lastError, which is an error rather
    --    than the "nothing went wrong, here is why the numbers are empty" note
    --    syncNote means. Carrying an error across would mislabel a stale
    --    message as an explanation, so it starts NULL instead.
    UPDATE "Site" s
    SET "aiConsentGranted" = c."aiConsentGranted",
        "aiConsentAt"      = c."aiConsentAt",
        "aiConsentBy"      = c."aiConsentBy"
    FROM "GscConnection" c
    WHERE c."siteId" = s."id";

  END IF;
END $$;

-- 6. Now the structural changes from the schema diff.
DROP TABLE IF EXISTS "GscConnection";

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'PropertyAccess_accountId_fkey'
  ) THEN
    ALTER TABLE "PropertyAccess"
      ADD CONSTRAINT "PropertyAccess_accountId_fkey"
      FOREIGN KEY ("accountId") REFERENCES "GoogleAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'PropertyAccess_siteId_fkey'
  ) THEN
    ALTER TABLE "PropertyAccess"
      ADD CONSTRAINT "PropertyAccess_siteId_fkey"
      FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;