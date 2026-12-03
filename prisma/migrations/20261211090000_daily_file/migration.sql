-- CreateTable
CREATE TABLE "DailyFile" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "userId" UUID NOT NULL,
    "day" VARCHAR(10) NOT NULL,
    "number" INTEGER NOT NULL,
    "moves" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DailyFile_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DailyFile_userId_day_key" ON "DailyFile"("userId", "day");

-- AddForeignKey
ALTER TABLE "DailyFile" ADD CONSTRAINT "DailyFile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
