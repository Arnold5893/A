-- Align DailyPlanIndex.templateId with schema.prisma (no default).
-- The DEFAULT 'daily-default' was only needed to backfill existing rows when the
-- column was introduced; new rows always supply templateId explicitly.
ALTER TABLE "DailyPlanIndex" ALTER COLUMN "templateId" DROP DEFAULT;
