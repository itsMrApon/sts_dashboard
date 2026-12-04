-- CreateTable
CREATE TABLE "ServiceActivity" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "workspaceId" UUID NOT NULL,
    "service" VARCHAR(16) NOT NULL,
    "kind" VARCHAR(16) NOT NULL,
    "via" VARCHAR(16) NOT NULL,
    "visitorId" VARCHAR(160),
    "ref" VARCHAR(255),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ServiceActivity_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ServiceActivity_workspaceId_createdAt_idx" ON "ServiceActivity"("workspaceId", "createdAt");

-- CreateIndex
CREATE INDEX "ServiceActivity_ref_idx" ON "ServiceActivity"("ref");

-- AddForeignKey
ALTER TABLE "ServiceActivity" ADD CONSTRAINT "ServiceActivity_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
