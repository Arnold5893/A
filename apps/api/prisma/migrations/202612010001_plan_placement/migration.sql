ALTER TABLE "Document" ADD COLUMN "defaultGroupId" TEXT;
ALTER TABLE "Task" ADD COLUMN "dailyDocumentId" TEXT;
ALTER TABLE "Task" ADD COLUMN "calendarOverride" BOOLEAN;
ALTER TABLE "Task" ADD COLUMN "recordsOverride" BOOLEAN;
CREATE INDEX "Task_dailyDocumentId_idx" ON "Task"("dailyDocumentId");
CREATE TABLE "TaskMutation" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "ownerId" TEXT NOT NULL,
  "taskId" TEXT NOT NULL,
  "snapshot" JSONB NOT NULL,
  "resultVersion" INTEGER NOT NULL,
  "undone" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "TaskMutation_ownerId_taskId_idx" ON "TaskMutation"("ownerId", "taskId");
-- Only unambiguous placements are backfilled. Legacy repair reports the rest.
UPDATE "Task" t SET "dailyDocumentId" = p."documentId"
FROM "DailyPlanIndex" p
WHERE p."ownerId" = t."ownerId" AND p."recordDate" = t."recordDate"
  AND EXISTS (SELECT 1 FROM "DocumentTask" r WHERE r."documentId" = p."documentId" AND r."taskId" = t."id");
