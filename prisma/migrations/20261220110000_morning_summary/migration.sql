-- Lead → Automation: where the morning summary goes (email, telegram, off). Null keeps the old behaviour.
ALTER TABLE "CallIntelSettings" ADD COLUMN "morningSummary" VARCHAR(10);
