-- Brain → Memory notes tied to the lead they are about (not only their email).
ALTER TABLE "BrainMemory" ADD COLUMN "personLeadId" UUID;
CREATE INDEX "BrainMemory_personLeadId_idx" ON "BrainMemory"("personLeadId");
ALTER TABLE "BrainMemory" ADD CONSTRAINT "BrainMemory_personLeadId_fkey" FOREIGN KEY ("personLeadId") REFERENCES "CallIntelLead"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Notes already kept about someone: tie them to the lead with that email.
UPDATE "BrainMemory" m
SET "personLeadId" = l."id"
FROM "CallIntelLead" l
WHERE m."personLeadId" IS NULL
  AND m."personEmail" IS NOT NULL
  AND l."userId" = m."userId"
  AND lower(l."email") = m."personEmail";

-- Project buyers who are already leads (same address, or the WhatsApp-only address): tie them.
UPDATE "Contact" c
SET "leadId" = l."id"
FROM "CallIntelLead" l
WHERE c."leadId" IS NULL
  AND l."userId" = c."userId"
  AND (
    (c."email" IS NOT NULL AND lower(l."email") = lower(c."email"))
    OR (c."email" IS NULL AND c."phone" IS NOT NULL AND lower(l."email") = 'whatsapp-' || regexp_replace(c."phone", '\D', '', 'g') || '@lead.invalid')
  );
