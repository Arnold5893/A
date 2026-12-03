-- CreateTable
CREATE TABLE "TimeSlot" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "hour" INTEGER NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'normal',
    "note" TEXT NOT NULL DEFAULT '',
    "planTaskId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TimeSlot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TimeSlotTask" (
    "id" TEXT NOT NULL,
    "slotId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'work',

    CONSTRAINT "TimeSlotTask_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TimeSlot_ownerId_date_idx" ON "TimeSlot"("ownerId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "TimeSlot_ownerId_date_hour_key" ON "TimeSlot"("ownerId", "date", "hour");

-- CreateIndex
CREATE INDEX "TimeSlotTask_taskId_idx" ON "TimeSlotTask"("taskId");

-- CreateIndex
CREATE UNIQUE INDEX "TimeSlotTask_slotId_taskId_key" ON "TimeSlotTask"("slotId", "taskId");

-- AddForeignKey
ALTER TABLE "TimeSlotTask" ADD CONSTRAINT "TimeSlotTask_slotId_fkey" FOREIGN KEY ("slotId") REFERENCES "TimeSlot"("id") ON DELETE CASCADE ON UPDATE CASCADE;
