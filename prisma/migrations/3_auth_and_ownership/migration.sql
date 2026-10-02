-- Identity: users, sessions, accounts, verifications, leads, and per-user site
-- ownership.
--
-- Written by hand rather than generated, for the same reason as
-- `1_google_accounts`: a migration nobody read is a migration with faults in it,
-- and that is exactly how three of them reached production.
--
-- Two rules applied throughout:
--
--   * Every statement is additive. Nothing drops or rewrites a column that
--     already holds data.
--   * Every statement is guarded, so this runs identically against a database
--     that already has rows (production, the local dev database) and one that is
--     empty. `CREATE TABLE IF NOT EXISTS` and `pg_constraint` checks cover both.

-- ---------------------------------------------------------------------------
-- Identity tables
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS "User" (
    "id"            TEXT NOT NULL,
    "name"          TEXT NOT NULL,
    "email"         TEXT NOT NULL,
    "emailVerified" BOOLEAN NOT NULL DEFAULT false,
    "image"         TEXT,
    "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"     TIMESTAMP(3) NOT NULL,
    "plan"          TEXT NOT NULL DEFAULT 'trial',
    "trialEndsAt"   TIMESTAMP(3),
    "isOperator"    BOOLEAN NOT NULL DEFAULT false,
    "marketingOptIn" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- Unique on email, added separately so a re-run against a database that already
-- has the table is a no-op rather than a duplicate-object error.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'User_email_key'
  ) THEN
    ALTER TABLE "User" ADD CONSTRAINT "User_email_key" UNIQUE ("email");
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "User_plan_idx" ON "User"("plan");

CREATE TABLE IF NOT EXISTS "Session" (
    "id"        TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "token"     TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "userId"    TEXT NOT NULL,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "Session_token_key" ON "Session"("token");
CREATE INDEX IF NOT EXISTS "Session_userId_idx" ON "Session"("userId");

CREATE TABLE IF NOT EXISTS "Account" (
    "id"                    TEXT NOT NULL,
    "accountId"             TEXT NOT NULL,
    "providerId"            TEXT NOT NULL,
    "userId"                TEXT NOT NULL,
    "accessToken"           TEXT,
    "refreshToken"          TEXT,
    "idToken"               TEXT,
    "accessTokenExpiresAt"  TIMESTAMP(3),
    "refreshTokenExpiresAt" TIMESTAMP(3),
    "scope"                 TEXT,
    "password"              TEXT,
    "createdAt"             TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"             TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Account_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "Account_providerId_accountId_key"
  ON "Account"("providerId", "accountId");
CREATE INDEX IF NOT EXISTS "Account_userId_idx" ON "Account"("userId");

CREATE TABLE IF NOT EXISTS "Verification" (
    "id"         TEXT NOT NULL,
    "identifier" TEXT NOT NULL,
    "value"      TEXT NOT NULL,
    "expiresAt"  TIMESTAMP(3) NOT NULL,
    "createdAt"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"  TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Verification_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "Verification_identifier_idx" ON "Verification"("identifier");

-- ---------------------------------------------------------------------------
-- Leads
--
-- Separate from "User" on purpose: a lead has not signed up, has no password,
-- and must never become a half-created account that later gets mistaken for a
-- customer.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS "Lead" (
    "id"              TEXT NOT NULL,
    "email"           TEXT NOT NULL,
    "siteUrl"         TEXT NOT NULL,
    "crawlRunId"      TEXT,
    "marketingOptIn"  BOOLEAN NOT NULL DEFAULT false,
    "ownerId"         TEXT,
    "createdAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Lead_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "Lead_email_idx" ON "Lead"("email");
CREATE INDEX IF NOT EXISTS "Lead_createdAt_idx" ON "Lead"("createdAt");

-- ---------------------------------------------------------------------------
-- Site ownership
--
-- The load-bearing change in this migration.
--
-- Until now `Site` had no owner, so `loadAllSites` returned every site in the
-- database to anyone who loaded the page. Correct for one operator; a data leak
-- the moment there is a second customer.
--
-- Nullable on purpose. This migration cannot know who should own the rows that
-- already exist, and assigning an owner by guess would be worse than leaving
-- them visibly unowned — a guessed owner would then read as a real tenancy
-- boundary. Unowned sites are operator-only and claimable.
-- ---------------------------------------------------------------------------

ALTER TABLE "Site" ADD COLUMN IF NOT EXISTS "ownerId" TEXT;

CREATE INDEX IF NOT EXISTS "Site_ownerId_idx" ON "Site"("ownerId");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'Site_ownerId_fkey'
  ) THEN
    ALTER TABLE "Site"
      ADD CONSTRAINT "Site_ownerId_fkey"
      FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'Lead_ownerId_fkey'
  ) THEN
    ALTER TABLE "Lead"
      ADD CONSTRAINT "Lead_ownerId_fkey"
      FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'Session_userId_fkey'
  ) THEN
    ALTER TABLE "Session"
      ADD CONSTRAINT "Session_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'Account_userId_fkey'
  ) THEN
    ALTER TABLE "Account"
      ADD CONSTRAINT "Account_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

COMMENT ON COLUMN "Site"."ownerId" IS
  'Owning account. NULL means unowned: operator-visible and claimable, never assigned by guess.';
COMMENT ON COLUMN "Lead"."marketingOptIn" IS
  'Separate consent from transactional email. Defaults false and must be set explicitly.';
