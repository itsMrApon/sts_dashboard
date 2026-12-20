-- A lead's personal link to one of the creator's Sales projects (/l/<token>), lead page → Send a project.
CREATE TABLE "LeadProjectLink" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "userId" UUID NOT NULL,
    "leadId" UUID NOT NULL,
    "webinarId" UUID NOT NULL,
    "token" VARCHAR(32) NOT NULL,
    "contactId" UUID,
    "sentAt" TIMESTAMP(3),
    "firstOpenedAt" TIMESTAMP(3),
    "lastOpenedAt" TIMESTAMP(3),
    "openCount" INTEGER NOT NULL DEFAULT 0,
    "chatCount" INTEGER NOT NULL DEFAULT 0,
    "callCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LeadProjectLink_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "LeadProjectLink_leadId_key" ON "LeadProjectLink"("leadId");
CREATE UNIQUE INDEX "LeadProjectLink_token_key" ON "LeadProjectLink"("token");
CREATE INDEX "LeadProjectLink_userId_idx" ON "LeadProjectLink"("userId");
CREATE INDEX "LeadProjectLink_webinarId_idx" ON "LeadProjectLink"("webinarId");
CREATE INDEX "LeadProjectLink_contactId_idx" ON "LeadProjectLink"("contactId");

ALTER TABLE "LeadProjectLink" ADD CONSTRAINT "LeadProjectLink_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "CallIntelLead"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LeadProjectLink" ADD CONSTRAINT "LeadProjectLink_webinarId_fkey" FOREIGN KEY ("webinarId") REFERENCES "Webinar"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Buyer records that belong to a lead (they came through the lead's personal link).
ALTER TABLE "Contact" ADD COLUMN "leadId" UUID;
CREATE INDEX "Contact_leadId_idx" ON "Contact"("leadId");
ALTER TABLE "Contact" ADD CONSTRAINT "Contact_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "CallIntelLead"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Suggest for leads: which lead sources and business types a project is offered for.
ALTER TABLE "Webinar" ADD COLUMN "leadSources" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "Webinar" ADD COLUMN "leadCategories" TEXT[] DEFAULT ARRAY[]::TEXT[];
