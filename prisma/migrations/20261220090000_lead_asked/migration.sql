-- Asked (their number): the problem a lead named and what it costs them. Additive only.
ALTER TABLE "CallIntelLead" ADD COLUMN "askedProblem" TEXT;
ALTER TABLE "CallIntelLead" ADD COLUMN "askedCost" INTEGER;
ALTER TABLE "CallIntelLead" ADD COLUMN "askedCurrency" VARCHAR(3);
ALTER TABLE "CallIntelLead" ADD COLUMN "askedPeriod" VARCHAR(8);
ALTER TABLE "CallIntelLead" ADD COLUMN "askedFrom" VARCHAR(12);
ALTER TABLE "CallIntelLead" ADD COLUMN "askedAt" TIMESTAMP(3);
