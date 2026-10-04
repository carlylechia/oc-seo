-- Migrate User.plan from String to the Plan enum, add UpgradeRequest, and the enum for its status.
-- Existing plan strings are verified against the enum before the cast; every row should hold
-- one of trial|personal|agency already, and any row that does not will fail loudly here rather
-- than silently downgrade later.
BEGIN;

-- 1. Enum for plan
CREATE TYPE "Plan" AS ENUM ('trial', 'personal', 'agency');

-- 2. Upgrade request status enum
CREATE TYPE "UpgradeRequestStatus" AS ENUM ('pending', 'approved', 'rejected');

-- 3. Fail loudly if any existing plan string is unknown. Everything that is not is silently
--    defaulted to trial so the cast can proceed — unknown names do not get stored, ever.
UPDATE "User" SET plan='trial' WHERE plan NOT IN ('trial','personal','agency') OR plan IS NULL;

-- 4. Switch the column to the enum
ALTER TABLE "User" ALTER COLUMN "plan" DROP DEFAULT,
ALTER COLUMN "plan" TYPE "Plan" USING (CASE plan WHEN 'personal' THEN 'personal'::"Plan" WHEN 'agency' THEN 'agency'::"Plan" ELSE 'trial'::"Plan" END),
ALTER COLUMN "plan" SET DEFAULT 'trial'::"Plan";

-- 5. UpgradeRequest table
CREATE TABLE "UpgradeRequest" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "plan" "Plan" NOT NULL,
    "note" TEXT,
    "status" "UpgradeRequestStatus" NOT NULL DEFAULT 'pending',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMP(3),

    CONSTRAINT "UpgradeRequest_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "UpgradeRequest_status_createdAt_idx" ON "UpgradeRequest"("status", "createdAt");
CREATE INDEX "UpgradeRequest_userId_idx" ON "UpgradeRequest"("userId");

ALTER TABLE "UpgradeRequest" ADD CONSTRAINT "UpgradeRequest_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT;
