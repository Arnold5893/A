ALTER TABLE "Document" ADD COLUMN "calendarBase" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Document" ADD COLUMN "recordsBase" BOOLEAN NOT NULL DEFAULT false;
UPDATE "Document" SET "calendarBase"="calendarDefault", "recordsBase"="recordsDefault";
CREATE TABLE "NodeConnection" (
 "nodeId" TEXT NOT NULL PRIMARY KEY,
 "calendar" BOOLEAN,
 "records" BOOLEAN,
 CONSTRAINT "NodeConnection_nodeId_fkey" FOREIGN KEY ("nodeId") REFERENCES "Node"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
