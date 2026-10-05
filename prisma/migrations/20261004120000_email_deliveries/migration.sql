-- Record every outbound transactional email, so a missing or failing provider is
-- visible in the admin console instead of only in stdout.
--
-- This is additive: no existing table changes shape, and no existing feature
-- depends on the rows. The app degrades exactly as before if this table is
-- empty — it is an observability and manual-fallback layer, not a new gate.
BEGIN;

CREATE TYPE "EmailKind" AS ENUM ('scan_report', 'password_reset', 'upgrade_request', 'account_created', 'test');
CREATE TYPE "EmailStatus" AS ENUM ('queued', 'sent', 'failed', 'manual');

CREATE TABLE "EmailDelivery" (
    "id" TEXT NOT NULL,
    "to" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "kind" "EmailKind" NOT NULL,
    "status" "EmailStatus" NOT NULL DEFAULT 'queued',
    "providerId" TEXT,
    "error" TEXT,
    "manualAt" TIMESTAMP(3),
    "text" TEXT NOT NULL,
    "html" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMP(3),
    "userId" TEXT,
    "leadId" TEXT,
    "upgradeRequestId" TEXT,

    CONSTRAINT "EmailDelivery_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "EmailDelivery_status_createdAt_idx" ON "EmailDelivery"("status", "createdAt");
CREATE INDEX "EmailDelivery_kind_createdAt_idx" ON "EmailDelivery"("kind", "createdAt");
CREATE INDEX "EmailDelivery_to_idx" ON "EmailDelivery"("to");
CREATE INDEX "EmailDelivery_userId_idx" ON "EmailDelivery"("userId");

-- Set-null, not cascade: the delivery log must survive the customer. Deleting
-- an account should not erase the fact that we emailed them a password reset.
ALTER TABLE "EmailDelivery" ADD CONSTRAINT "EmailDelivery_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "EmailDelivery" ADD CONSTRAINT "EmailDelivery_leadId_fkey"
    FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "EmailDelivery" ADD CONSTRAINT "EmailDelivery_upgradeRequestId_fkey"
    FOREIGN KEY ("upgradeRequestId") REFERENCES "UpgradeRequest"("id") ON DELETE SET NULL ON UPDATE CASCADE;

COMMIT;
