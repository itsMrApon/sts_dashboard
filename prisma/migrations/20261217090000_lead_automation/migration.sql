-- Lead → Automation: outcomes, replies, follow-ups (Mautic) and the creator's rules.
ALTER TYPE "LeadActivityType" ADD VALUE 'EMAIL_EVENT';

ALTER TABLE "CallIntelLead" ADD COLUMN "outcome" VARCHAR(12);
ALTER TABLE "CallIntelLead" ADD COLUMN "outcomeAt" TIMESTAMP(3);
ALTER TABLE "CallIntelLead" ADD COLUMN "repliedAt" TIMESTAMP(3);
ALTER TABLE "CallIntelLead" ADD COLUMN "followUpRound" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "CallIntelLead" ADD COLUMN "hotAt" TIMESTAMP(3);
ALTER TABLE "CallIntelLead" ADD COLUMN "emailOptOutAt" TIMESTAMP(3);
ALTER TABLE "CallIntelLead" ADD COLUMN "mauticContactId" INTEGER;
ALTER TABLE "CallIntelLead" ADD COLUMN "mauticCampaignId" INTEGER;
ALTER TABLE "CallIntelLead" ADD COLUMN "mauticFollowUpAt" TIMESTAMP(3);
ALTER TABLE "CallIntelLead" ADD COLUMN "mauticStopReason" VARCHAR(16);
ALTER TABLE "CallIntelLead" ADD COLUMN "mauticStoppedAt" TIMESTAMP(3);
ALTER TABLE "CallIntelLead" ADD COLUMN "mauticSeenUntil" TIMESTAMP(3);
ALTER TABLE "CallIntelLead" ADD COLUMN "mauticOpenedAt" TIMESTAMP(3);
CREATE INDEX "CallIntelLead_userId_approachedAt_idx" ON "CallIntelLead"("userId", "approachedAt");

ALTER TABLE "CallIntelSettings" ADD COLUMN "automationRules" JSONB;
