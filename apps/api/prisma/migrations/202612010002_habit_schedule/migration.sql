ALTER TABLE "HabitDefinition" ADD COLUMN "activeUntil" TEXT;
ALTER TABLE "HabitDefinition" ADD COLUMN "daysOfWeek" JSONB NOT NULL DEFAULT '[0,1,2,3,4,5,6]';
