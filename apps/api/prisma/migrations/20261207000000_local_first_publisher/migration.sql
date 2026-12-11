CREATE TABLE "PublishedSpace" (
 "ownerId" TEXT NOT NULL PRIMARY KEY,
 "workspaceId" TEXT NOT NULL,
 "deviceId" TEXT NOT NULL,
 "generation" TEXT NOT NULL,
 "revision" INTEGER NOT NULL DEFAULT -1,
 "snapshot" JSONB NOT NULL,
 "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE UNIQUE INDEX "PublishedSpace_workspaceId_key" ON "PublishedSpace"("workspaceId");
CREATE TABLE "ServerIdentity" ("id" TEXT NOT NULL PRIMARY KEY,"value" TEXT NOT NULL);
