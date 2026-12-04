-- AlterTable
ALTER TABLE "VoiceWizard" ADD COLUMN     "pagePath" VARCHAR(255);

-- The one website tour each business had so far becomes its home page tour.
UPDATE "VoiceWizard" SET "pagePath" = '/' WHERE "webinarId" IS NULL;

-- CreateTable
CREATE TABLE "WebsitePage" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "workspaceId" UUID NOT NULL,
    "path" VARCHAR(255) NOT NULL,
    "sections" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "seenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WebsitePage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WebsitePage_workspaceId_path_key" ON "WebsitePage"("workspaceId", "path");

-- AddForeignKey
ALTER TABLE "WebsitePage" ADD CONSTRAINT "WebsitePage_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
