-- AlterTable
ALTER TABLE "WhatsAppConnection" ADD COLUMN "greetingTemplate" VARCHAR(200),
ADD COLUMN "reminderTemplate" VARCHAR(200);

-- AlterTable
ALTER TABLE "EmailConnection" ADD COLUMN "inboundTokenEnc" TEXT,
ADD COLUMN "inboundTokenHash" VARCHAR(64),
ADD COLUMN "inboundSecretEnc" TEXT,
ADD COLUMN "replyAddress" VARCHAR(255),
ADD COLUMN "lastInboundAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "MessageConversation" ADD COLUMN "replyDueAt" TIMESTAMP(3);

-- CreateIndex
CREATE UNIQUE INDEX "EmailConnection_inboundTokenHash_key" ON "EmailConnection"("inboundTokenHash");

-- CreateIndex
CREATE INDEX "MessageConversation_replyDueAt_idx" ON "MessageConversation"("replyDueAt");
