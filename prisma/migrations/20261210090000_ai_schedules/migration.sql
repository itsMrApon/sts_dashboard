-- CreateTable
CREATE TABLE "AiSchedule" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "userId" UUID NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "job" TEXT NOT NULL,
    "cadence" VARCHAR(16) NOT NULL,
    "weekday" INTEGER,
    "minuteOfDay" INTEGER NOT NULL,
    "timezone" VARCHAR(64) NOT NULL,
    "threadId" UUID,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "nextRunAt" TIMESTAMP(3) NOT NULL,
    "lastRunAt" TIMESTAMP(3),
    "lastError" VARCHAR(300),
    "runCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiSchedule_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AiSchedule_enabled_nextRunAt_idx" ON "AiSchedule"("enabled", "nextRunAt");

-- CreateIndex
CREATE INDEX "AiSchedule_userId_idx" ON "AiSchedule"("userId");

-- CreateIndex
CREATE INDEX "AiSchedule_threadId_idx" ON "AiSchedule"("threadId");

-- AddForeignKey
ALTER TABLE "AiSchedule" ADD CONSTRAINT "AiSchedule_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

