-- What each tour section of a website page says, read by sts-ai from the page (Support → Tour).
ALTER TABLE "WebsitePage" ADD COLUMN "sectionText" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "WebsitePage" ADD COLUMN "readAt" TIMESTAMP(3);
