-- Schedules store their days (0 = Sunday … 6 = Saturday) instead of a cadence and one weekday.
ALTER TABLE "AiSchedule" DROP COLUMN "cadence",
DROP COLUMN "weekday",
ADD COLUMN     "days" INTEGER[];
