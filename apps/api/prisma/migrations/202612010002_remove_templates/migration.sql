BEGIN;

-- Keep the plan previously selected by Today when several plans share a date.
-- Only redundant lookup rows are removed; every document and task is retained.
WITH ranked AS (
  SELECT i."documentId", row_number() OVER (
    PARTITION BY i."ownerId", i."recordDate"
    ORDER BY
      (i."templateId" = COALESCE(p.settings->>'templateId', '')) DESC,
      (n."deletedAt" IS NULL) DESC,
      n."createdAt" ASC, i."documentId" ASC
  ) AS priority
  FROM "DailyPlanIndex" i
  JOIN "Node" n ON n.id = i."documentId"
  LEFT JOIN "ViewPreference" p ON p."ownerId" = i."ownerId"
    AND p."contextKey" = 'daily-default-template'
)
DELETE FROM "DailyPlanIndex" i USING ranked r
WHERE i."documentId" = r."documentId" AND r.priority > 1;

-- Preserve explicit deletion markers independently of the removed feature.
INSERT INTO "ViewPreference" ("ownerId", "contextKey", settings, version)
SELECT DISTINCT "ownerId", 'daily-deleted:' || right("contextKey", 10),
  '{"deleted":true}'::jsonb, 1
FROM "ViewPreference"
WHERE "contextKey" ~ '^daily-deleted:.+:[0-9]{4}-[0-9]{2}-[0-9]{2}$'
ON CONFLICT ("ownerId", "contextKey") DO NOTHING;

DELETE FROM "ViewPreference"
WHERE "contextKey" = 'daily-default-template'
   OR "contextKey" ~ '^daily-deleted:.+:[0-9]{4}-[0-9]{2}-[0-9]{2}$';

ALTER TABLE "DailyPlanIndex" DROP CONSTRAINT "DailyPlanIndex_pkey";
ALTER TABLE "DailyPlanIndex" DROP COLUMN "templateId";
ALTER TABLE "DailyPlanIndex" ADD PRIMARY KEY ("ownerId", "recordDate");
ALTER TABLE "Document" DROP COLUMN "templateOriginId";
ALTER TABLE "FolderSetting" DROP COLUMN "defaultTemplateId", DROP COLUMN "templateEnabled";
ALTER TABLE "UserSetting" DROP COLUMN "templateCalendarDefault", DROP COLUMN "templateRecordsDefault";
DROP TABLE "Template";

COMMIT;
