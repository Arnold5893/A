-- Membership now follows live plan references. Keep all task facts and history.
UPDATE "Document" SET "calendarDefault"=TRUE,"recordsDefault"=TRUE,"calendarBase"=TRUE,"recordsBase"=TRUE,"version"="version"+1
WHERE "nodeId" IN (SELECT "documentId" FROM "DailyPlanIndex") AND (NOT "calendarDefault" OR NOT "recordsDefault" OR NOT "calendarBase" OR NOT "recordsBase");
UPDATE "RecordGroup" SET "calendarEnabled"=TRUE,"recordsEnabled"=TRUE
WHERE "documentId" IN (SELECT "documentId" FROM "DailyPlanIndex");
-- Preserve detached undated records whose membership was retained by an old move.
UPDATE "Task" SET "directCalendar"="directCalendar" OR COALESCE("calendarOverride",FALSE),"directRecords"="directRecords" OR COALESCE("recordsOverride",FALSE)
WHERE "dailyDocumentId" IS NULL AND "recordDate" IS NULL;
UPDATE "Task" SET "calendarOverride"=NULL,"recordsOverride"=NULL
WHERE "calendarOverride" IS NOT NULL OR "recordsOverride" IS NOT NULL;
DELETE FROM "NodeConnection";
