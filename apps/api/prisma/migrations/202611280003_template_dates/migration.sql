ALTER TABLE "Template" ADD COLUMN "dateEnabled" BOOLEAN NOT NULL DEFAULT false;
UPDATE "Template" SET "dateEnabled" = true WHERE "name" = 'Daily Plan';
