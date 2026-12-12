-- 一个共享账号可以绑定多个本地空间：主键从 ownerId 换成独立 id，
-- 每行保留各自快照，active 标记接收者当前看到的共享内容。
ALTER TABLE "PublishedSpace" DROP CONSTRAINT "PublishedSpace_pkey";
ALTER TABLE "PublishedSpace" ADD COLUMN "id" TEXT;
ALTER TABLE "PublishedSpace" ADD COLUMN "active" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "PublishedSpace" ADD COLUMN "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
UPDATE "PublishedSpace" SET "id" = gen_random_uuid()::text;
ALTER TABLE "PublishedSpace" ALTER COLUMN "id" SET NOT NULL;
ALTER TABLE "PublishedSpace" ADD CONSTRAINT "PublishedSpace_pkey" PRIMARY KEY ("id");
CREATE INDEX "PublishedSpace_ownerId_active_idx" ON "PublishedSpace"("ownerId", "active");
