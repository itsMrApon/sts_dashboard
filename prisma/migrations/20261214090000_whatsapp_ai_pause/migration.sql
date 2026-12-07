-- The STS button's AI pause for WhatsApp: quiet until this time (null = answering).
ALTER TABLE "WhatsAppConnection" ADD COLUMN "aiPausedUntil" TIMESTAMP(3);
