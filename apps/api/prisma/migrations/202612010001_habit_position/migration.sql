-- 习惯支持拖拽排序，并修复 createdAt 相同时顺序不稳定的问题。
--
-- 已有数据的 createdAt 可能完全相同（同一次初始化创建），此时 Postgres 不保证
-- ORDER BY createdAt 的返回顺序，导致开关习惯后列表位置跳动。
-- 这里按 createdAt, id 给每个用户已有的习惯分配递增的 position。

ALTER TABLE "HabitDefinition" ADD COLUMN "position" DOUBLE PRECISION NOT NULL DEFAULT 0;

WITH ranked AS (
  SELECT id,
         ROW_NUMBER() OVER (
           PARTITION BY "ownerId"
           ORDER BY "createdAt", id
         ) - 1 AS rn
  FROM "HabitDefinition"
)
UPDATE "HabitDefinition" h
SET "position" = ranked.rn
FROM ranked
WHERE h.id = ranked.id;

CREATE INDEX "HabitDefinition_ownerId_position_idx" ON "HabitDefinition"("ownerId", "position");
