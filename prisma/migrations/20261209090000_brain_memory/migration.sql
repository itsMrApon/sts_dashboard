-- CreateTable
CREATE TABLE "BrainMemory" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "userId" UUID NOT NULL,
    "area" VARCHAR(16) NOT NULL,
    "kind" VARCHAR(16) NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "text" TEXT NOT NULL,
    "sourceType" VARCHAR(16) NOT NULL,
    "sourceId" VARCHAR(100),
    "sourceLabel" VARCHAR(200),
    "personEmail" VARCHAR(255),
    "status" VARCHAR(16) NOT NULL DEFAULT 'SUGGESTED',
    "replacesId" UUID,
    "fingerprint" VARCHAR(64) NOT NULL,
    "approvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BrainMemory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BrainMemoryCursor" (
    "userId" UUID NOT NULL,
    "sourceType" VARCHAR(16) NOT NULL,
    "scannedUntil" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BrainMemoryCursor_pkey" PRIMARY KEY ("userId","sourceType")
);

-- CreateIndex
CREATE UNIQUE INDEX "BrainMemory_userId_fingerprint_key" ON "BrainMemory"("userId", "fingerprint");

-- CreateIndex
CREATE INDEX "BrainMemory_userId_status_updatedAt_idx" ON "BrainMemory"("userId", "status", "updatedAt");

-- CreateIndex
CREATE INDEX "BrainMemory_userId_personEmail_idx" ON "BrainMemory"("userId", "personEmail");

-- AddForeignKey
ALTER TABLE "BrainMemory" ADD CONSTRAINT "BrainMemory_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BrainMemoryCursor" ADD CONSTRAINT "BrainMemoryCursor_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
