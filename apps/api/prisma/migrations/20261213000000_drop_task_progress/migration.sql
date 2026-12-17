-- 进度百分比从产品中去掉：数据保留在旧快照里，但不再写入、不再返回、不再排序。
ALTER TABLE "Task" DROP COLUMN "progressPercent";
