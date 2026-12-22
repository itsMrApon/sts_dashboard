-- Which region's database holds the account (us, eu, asia). Null = not picked yet.
ALTER TABLE "User" ADD COLUMN "dataRegion" VARCHAR(8);

-- Accounts that already have anything were made in this (the US) database, and accounts do not move.
UPDATE "User" u SET "dataRegion" = 'us'
WHERE EXISTS (SELECT 1 FROM "Tenant" t WHERE t."userId" = u."id")
   OR EXISTS (SELECT 1 FROM "UserVoiceCredential" c WHERE c."userId" = u."id");
