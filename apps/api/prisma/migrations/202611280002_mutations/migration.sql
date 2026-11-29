CREATE TABLE "DocumentMutation" (
  "documentId" TEXT NOT NULL,
  "clientMutationId" TEXT NOT NULL,
  "ownerId" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "contentHash" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DocumentMutation_pkey" PRIMARY KEY ("documentId", "clientMutationId")
);
ALTER TABLE "Task" ADD CONSTRAINT "estimate_nonnegative" CHECK ("estimatedMinutes" IS NULL OR "estimatedMinutes" >= 0);
ALTER TABLE "Node" ADD CONSTRAINT "node_kind" CHECK ("kind" IN ('folder', 'document'));
