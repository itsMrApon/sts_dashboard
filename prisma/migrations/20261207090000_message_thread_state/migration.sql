-- AlterTable
ALTER TABLE "MessageConversation" ADD COLUMN "title" VARCHAR(120),
ADD COLUMN "pinnedAt" TIMESTAMP(3),
ADD COLUMN "archivedAt" TIMESTAMP(3);
