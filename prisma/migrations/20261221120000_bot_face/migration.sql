-- The face of the creator's Messages bot (@sts). Additive: older images ignore it.
ALTER TABLE "Tenant" ADD COLUMN "botFace" VARCHAR(16);
