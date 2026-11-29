ALTER TABLE "FolderSetting" ADD COLUMN "prefixMode" TEXT NOT NULL DEFAULT 'none';
ALTER TABLE "FolderSetting" ADD COLUMN "prefixText" TEXT NOT NULL DEFAULT '';
UPDATE "FolderSetting" f SET "prefixMode"='date'
FROM "UserSetting" s WHERE s."dailyPlanFolderId"=f."nodeId";
ALTER TABLE "FolderSetting" DROP COLUMN "dateNameEnabled";
ALTER TABLE "FolderSetting" DROP COLUMN "dateNameSuffix";
ALTER TABLE "FolderSetting" ADD CONSTRAINT "FolderSetting_prefix_mode_check"
CHECK ("prefixMode" IN ('none','date','custom','date-custom'));
