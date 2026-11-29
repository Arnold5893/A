-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "emailVerified" BOOLEAN NOT NULL DEFAULT false,
    "image" TEXT,
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Shanghai',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "token" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "userId" TEXT NOT NULL,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Account" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "providerId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "accessToken" TEXT,
    "refreshToken" TEXT,
    "idToken" TEXT,
    "accessTokenExpiresAt" TIMESTAMP(3),
    "refreshTokenExpiresAt" TIMESTAMP(3),
    "scope" TEXT,
    "password" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Verification" (
    "id" TEXT NOT NULL,
    "identifier" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Verification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserSetting" (
    "ownerId" TEXT NOT NULL,
    "dailyPlanFolderId" TEXT,
    "templateCalendarDefault" BOOLEAN NOT NULL DEFAULT false,
    "templateRecordsDefault" BOOLEAN NOT NULL DEFAULT false,
    "initialized" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "UserSetting_pkey" PRIMARY KEY ("ownerId")
);

-- CreateTable
CREATE TABLE "Node" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "parentId" TEXT,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL DEFAULT '',
    "position" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Node_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Document" (
    "nodeId" TEXT NOT NULL,
    "recordDate" TEXT,
    "content" JSONB NOT NULL,
    "schemaVersion" INTEGER NOT NULL DEFAULT 1,
    "version" INTEGER NOT NULL DEFAULT 1,
    "includeHabits" BOOLEAN NOT NULL DEFAULT false,
    "calendarDefault" BOOLEAN NOT NULL DEFAULT false,
    "recordsDefault" BOOLEAN NOT NULL DEFAULT false,
    "templateOriginId" TEXT,
    "importMetadata" JSONB,

    CONSTRAINT "Document_pkey" PRIMARY KEY ("nodeId")
);

-- CreateTable
CREATE TABLE "FolderSetting" (
    "nodeId" TEXT NOT NULL,
    "view" TEXT NOT NULL DEFAULT 'gallery',
    "defaultTemplateId" TEXT,
    "templateEnabled" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "FolderSetting_pkey" PRIMARY KEY ("nodeId")
);

-- CreateTable
CREATE TABLE "Template" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "blueprint" JSONB NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "calendarDefault" BOOLEAN NOT NULL DEFAULT false,
    "recordsDefault" BOOLEAN NOT NULL DEFAULT false,
    "includeHabitsDefault" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "Template_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecordGroup" (
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "nodeIdInEditor" TEXT NOT NULL,
    "calendarEnabled" BOOLEAN NOT NULL DEFAULT false,
    "recordsEnabled" BOOLEAN NOT NULL DEFAULT false,
    "position" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "RecordGroup_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocumentTask" (
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "DocumentTask_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Task" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "title" TEXT NOT NULL DEFAULT '',
    "recordDate" TEXT,
    "scheduledStart" TIMESTAMP(3),
    "scheduledEnd" TIMESTAMP(3),
    "estimatedMinutes" DOUBLE PRECISION,
    "estimatedRaw" TEXT,
    "completed" BOOLEAN DEFAULT false,
    "progressPercent" DOUBLE PRECISION,
    "reflection" TEXT,
    "linkedDocumentId" TEXT,
    "directCalendar" BOOLEAN NOT NULL DEFAULT false,
    "directRecords" BOOLEAN NOT NULL DEFAULT false,
    "habitId" TEXT,
    "habitTargetSnapshot" DOUBLE PRECISION,
    "completionMode" TEXT NOT NULL DEFAULT 'check',
    "customValues" JSONB NOT NULL DEFAULT '{}',
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "completedAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "Task_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TimeEntry" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "durationSeconds" DOUBLE PRECISION,
    "rawText" TEXT,
    "startedAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "note" TEXT NOT NULL DEFAULT '',
    "source" TEXT NOT NULL DEFAULT 'segment',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TimeEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HabitDefinition" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'check',
    "targetMinutes" DOUBLE PRECISION,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "activeFrom" TEXT NOT NULL,
    "tags" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "HabitDefinition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HabitOccurrence" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "habitId" TEXT NOT NULL,
    "recordDate" TEXT NOT NULL,
    "taskId" TEXT,
    "suppressed" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "HabitOccurrence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Tag" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "Tag_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TaskTag" (
    "taskId" TEXT NOT NULL,
    "tagId" TEXT NOT NULL,

    CONSTRAINT "TaskTag_pkey" PRIMARY KEY ("taskId","tagId")
);

-- CreateTable
CREATE TABLE "CustomField" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "options" JSONB NOT NULL DEFAULT '[]',
    "archivedAt" TIMESTAMP(3),

    CONSTRAINT "CustomField_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ViewPreference" (
    "ownerId" TEXT NOT NULL,
    "contextKey" TEXT NOT NULL,
    "settings" JSONB NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "ViewPreference_pkey" PRIMARY KEY ("ownerId","contextKey")
);

-- CreateTable
CREATE TABLE "ShareGrant" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "viewerId" TEXT NOT NULL,
    "scope" TEXT NOT NULL DEFAULT 'records',
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "ShareGrant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Comment" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "rootId" TEXT,
    "replyToId" TEXT,
    "body" TEXT NOT NULL,
    "clientMutationId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "Comment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImportReceipt" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "clientImportId" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ImportReceipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DailyPlanIndex" (
    "ownerId" TEXT NOT NULL,
    "folderId" TEXT NOT NULL,
    "recordDate" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,

    CONSTRAINT "DailyPlanIndex_pkey" PRIMARY KEY ("ownerId","folderId","recordDate")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "Session_token_key" ON "Session"("token");

-- CreateIndex
CREATE INDEX "Session_userId_idx" ON "Session"("userId");

-- CreateIndex
CREATE INDEX "Account_userId_idx" ON "Account"("userId");

-- CreateIndex
CREATE INDEX "Verification_identifier_idx" ON "Verification"("identifier");

-- CreateIndex
CREATE INDEX "Node_ownerId_parentId_position_idx" ON "Node"("ownerId", "parentId", "position");

-- CreateIndex
CREATE INDEX "RecordGroup_documentId_calendarEnabled_recordsEnabled_idx" ON "RecordGroup"("documentId", "calendarEnabled", "recordsEnabled");

-- CreateIndex
CREATE UNIQUE INDEX "RecordGroup_documentId_nodeIdInEditor_key" ON "RecordGroup"("documentId", "nodeIdInEditor");

-- CreateIndex
CREATE INDEX "DocumentTask_taskId_idx" ON "DocumentTask"("taskId");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentTask_documentId_taskId_key" ON "DocumentTask"("documentId", "taskId");

-- CreateIndex
CREATE INDEX "Task_ownerId_recordDate_deletedAt_idx" ON "Task"("ownerId", "recordDate", "deletedAt");

-- CreateIndex
CREATE INDEX "TimeEntry_taskId_idx" ON "TimeEntry"("taskId");

-- CreateIndex
CREATE INDEX "HabitDefinition_ownerId_enabled_idx" ON "HabitDefinition"("ownerId", "enabled");

-- CreateIndex
CREATE UNIQUE INDEX "HabitOccurrence_taskId_key" ON "HabitOccurrence"("taskId");

-- CreateIndex
CREATE UNIQUE INDEX "HabitOccurrence_ownerId_habitId_recordDate_key" ON "HabitOccurrence"("ownerId", "habitId", "recordDate");

-- CreateIndex
CREATE UNIQUE INDEX "Tag_ownerId_name_key" ON "Tag"("ownerId", "name");

-- CreateIndex
CREATE INDEX "ShareGrant_viewerId_revokedAt_idx" ON "ShareGrant"("viewerId", "revokedAt");

-- CreateIndex
CREATE UNIQUE INDEX "ShareGrant_ownerId_viewerId_key" ON "ShareGrant"("ownerId", "viewerId");

-- CreateIndex
CREATE INDEX "Comment_ownerId_taskId_createdAt_idx" ON "Comment"("ownerId", "taskId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Comment_authorId_clientMutationId_key" ON "Comment"("authorId", "clientMutationId");

-- CreateIndex
CREATE UNIQUE INDEX "ImportReceipt_ownerId_clientImportId_key" ON "ImportReceipt"("ownerId", "clientImportId");

-- CreateIndex
CREATE UNIQUE INDEX "DailyPlanIndex_documentId_key" ON "DailyPlanIndex"("documentId");

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Account" ADD CONSTRAINT "Account_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Node" ADD CONSTRAINT "Node_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "Node"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_nodeId_fkey" FOREIGN KEY ("nodeId") REFERENCES "Node"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FolderSetting" ADD CONSTRAINT "FolderSetting_nodeId_fkey" FOREIGN KEY ("nodeId") REFERENCES "Node"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecordGroup" ADD CONSTRAINT "RecordGroup_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document"("nodeId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentTask" ADD CONSTRAINT "DocumentTask_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document"("nodeId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentTask" ADD CONSTRAINT "DocumentTask_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "RecordGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentTask" ADD CONSTRAINT "DocumentTask_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimeEntry" ADD CONSTRAINT "TimeEntry_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskTag" ADD CONSTRAINT "TaskTag_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskTag" ADD CONSTRAINT "TaskTag_tagId_fkey" FOREIGN KEY ("tagId") REFERENCES "Tag"("id") ON DELETE CASCADE ON UPDATE CASCADE;


ALTER TABLE "Task" ADD CONSTRAINT "task_progress_range" CHECK ("progressPercent" IS NULL OR "progressPercent" BETWEEN 0 AND 100);
ALTER TABLE "TimeEntry" ADD CONSTRAINT "duration_nonnegative" CHECK ("durationSeconds" IS NULL OR "durationSeconds" >= 0);
