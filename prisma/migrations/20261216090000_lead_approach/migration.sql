-- Lead approval and the calendar approach slot (Lead → Calendar "Ready to approach").
ALTER TABLE "CallIntelLead" ADD COLUMN "approvedAt" TIMESTAMP(3);
ALTER TABLE "CallIntelLead" ADD COLUMN "approachChannel" VARCHAR(12);
ALTER TABLE "CallIntelLead" ADD COLUMN "approachNote" TEXT;
ALTER TABLE "CallIntelLead" ADD COLUMN "approachPriority" SMALLINT;
ALTER TABLE "CallIntelLead" ADD COLUMN "approachAt" TIMESTAMP(3);
ALTER TABLE "CallIntelLead" ADD COLUMN "approachedAt" TIMESTAMP(3);
CREATE INDEX "CallIntelLead_userId_approvedAt_idx" ON "CallIntelLead"("userId", "approvedAt");
