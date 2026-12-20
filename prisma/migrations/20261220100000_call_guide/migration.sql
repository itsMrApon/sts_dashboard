-- Call guide: the creator's loss calculators, and the results worked out with each lead. Additive only.
ALTER TABLE "CallIntelLead" ADD COLUMN "askedCalc" JSONB;
ALTER TABLE "CallIntelSettings" ADD COLUMN "callGuide" JSONB;
