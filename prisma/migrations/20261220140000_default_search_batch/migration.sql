-- The Default search fills one batch over several days; this is when it last added to it.
ALTER TABLE "LeadSearchBatch" ADD COLUMN "lastFilledAt" TIMESTAMP(3);
