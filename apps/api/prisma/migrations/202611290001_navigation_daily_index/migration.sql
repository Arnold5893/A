ALTER TABLE "FolderSetting" ADD COLUMN "dateNameEnabled" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "FolderSetting" ADD COLUMN "dateNameSuffix" TEXT NOT NULL DEFAULT '';
ALTER TABLE "DailyPlanIndex" ADD COLUMN "templateId" TEXT NOT NULL DEFAULT 'daily-default';
UPDATE "DailyPlanIndex" AS i SET "templateId" = d."templateOriginId"
FROM "Document" AS d WHERE d."nodeId"=i."documentId" AND d."templateOriginId" IS NOT NULL;
DELETE FROM "DailyPlanIndex" a USING "DailyPlanIndex" b
WHERE a."ownerId"=b."ownerId" AND a."templateId"=b."templateId" AND a."recordDate"=b."recordDate" AND a.ctid>b.ctid;
ALTER TABLE "DailyPlanIndex" DROP CONSTRAINT "DailyPlanIndex_pkey";
ALTER TABLE "DailyPlanIndex" ADD PRIMARY KEY ("ownerId","templateId","recordDate");
ALTER TABLE "Document" DROP COLUMN "recordDate";
ALTER TABLE "Template" DROP COLUMN "dateEnabled";
