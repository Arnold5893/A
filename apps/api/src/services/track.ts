import { db, transact, type Tx } from '../db/index.js';
import { fail } from './common.js';
import type { TimeSlotDTO, TimeSlotKind, TimeSlotTaskType } from '../../../../packages/contracts/index.js';

type SlotRow = {
  id: string;
  date: string;
  hour: number;
  kind: string;
  note: string;
  planTaskId: string | null;
  tasks: { taskId: string; type: string }[];
};

export interface UpsertSlotInput {
  date: string;
  hour: number;
  kind: TimeSlotKind;
  note?: string;
  planTaskId?: string | null;
  tasks?: { taskId: string; type: TimeSlotTaskType }[];
}

export interface BulkSlotInput {
  date: string;
  hours: number[];
  kind: 'normal' | 'sleep' | 'untracked';
}

async function toDTOs(tx: typeof db | Tx, ownerId: string, rows: SlotRow[]): Promise<TimeSlotDTO[]> {
  const ids = new Set<string>();
  for (const row of rows) {
    if (row.planTaskId) ids.add(row.planTaskId);
    for (const task of row.tasks) ids.add(task.taskId);
  }
  const titles = new Map(
    ids.size
      ? (await tx.task.findMany({ where: { ownerId, id: { in: [...ids] } }, select: { id: true, title: true } })).map(task => [task.id, task.title])
      : []
  );
  return rows.map(row => ({
    id: row.id,
    date: row.date,
    hour: row.hour,
    kind: row.kind as TimeSlotKind,
    note: row.note,
    planTaskId: row.planTaskId,
    planTaskTitle: row.planTaskId ? titles.get(row.planTaskId) ?? null : null,
    tasks: row.tasks.map(task => ({
      taskId: task.taskId,
      type: task.type as TimeSlotTaskType,
      title: titles.get(task.taskId) ?? '已删除任务'
    }))
  }));
}

function dedupeTasks(tasks: { taskId: string; type: TimeSlotTaskType }[] = []) {
  const result = new Map<string, TimeSlotTaskType>();
  for (const task of tasks) result.set(task.taskId, task.type);
  return [...result].map(([taskId, type]) => ({ taskId, type }));
}

async function assertOwnedTasks(tx: Tx, ownerId: string, ids: string[]) {
  if (!ids.length) return;
  const owned = await tx.task.findMany({ where: { ownerId, id: { in: ids }, deletedAt: null }, select: { id: true } });
  if (owned.length !== ids.length) fail('NOT_FOUND', '任务不存在或无权访问', 404);
}

export async function listTimeSlots(ownerId: string, date: string) {
  const rows = await db.timeSlot.findMany({ where: { ownerId, date }, include: { tasks: true }, orderBy: { hour: 'asc' } });
  return toDTOs(db, ownerId, rows);
}

export async function listWeekSlots(ownerId: string, start: string, end: string) {
  const from = Date.parse(`${start}T00:00:00Z`);
  const to = Date.parse(`${end}T00:00:00Z`);
  if (!Number.isFinite(from) || !Number.isFinite(to) || to < from || (to - from) / 86400000 > 62) {
    fail('BAD_RANGE', '时间范围不合法');
  }
  const rows = await db.timeSlot.findMany({
    where: { ownerId, date: { gte: start, lte: end } },
    include: { tasks: true },
    orderBy: [{ date: 'asc' }, { hour: 'asc' }]
  });
  return { start, end, slots: await toDTOs(db, ownerId, rows) };
}

export async function upsertTimeSlot(ownerId: string, input: UpsertSlotInput) {
  const tasks = dedupeTasks(input.tasks);
  const planTaskId = input.kind === 'plan' ? input.planTaskId ?? null : null;
  if (input.kind === 'plan' && !planTaskId) fail('BAD_PLAN', '计划小时需要选择一个任务');
  const ids = [...new Set([...tasks.map(task => task.taskId), ...(planTaskId ? [planTaskId] : [])])];
  return transact(ownerId, async tx => {
    await assertOwnedTasks(tx, ownerId, ids);
    const slot = await tx.timeSlot.upsert({
      where: { ownerId_date_hour: { ownerId, date: input.date, hour: input.hour } },
      create: { ownerId, date: input.date, hour: input.hour, kind: input.kind, note: input.note ?? '', planTaskId },
      update: { kind: input.kind, note: input.note ?? '', planTaskId }
    });
    await tx.timeSlotTask.deleteMany({ where: { slotId: slot.id } });
    if (input.kind === 'normal' && tasks.length) {
      await tx.timeSlotTask.createMany({ data: tasks.map(task => ({ slotId: slot.id, taskId: task.taskId, type: task.type })) });
    }
    // 一个任务全天内只能有一处「完成」：把其它小时的 done 自动降级为 work。
    const done = tasks.filter(task => task.type === 'done').map(task => task.taskId);
    if (done.length) {
      await tx.timeSlotTask.updateMany({
        where: { slot: { ownerId, date: input.date }, taskId: { in: done }, slotId: { not: slot.id } },
        data: { type: 'work' }
      });
    }
    const row = await tx.timeSlot.findUniqueOrThrow({ where: { id: slot.id }, include: { tasks: true } });
    return (await toDTOs(tx, ownerId, [row]))[0];
  });
}

export async function bulkTimeSlots(ownerId: string, input: BulkSlotInput) {
  const hours = [...new Set(input.hours)].sort((a, b) => a - b);
  if (!hours.length) return { date: input.date, slots: [] as TimeSlotDTO[] };
  return transact(ownerId, async tx => {
    for (const hour of hours) {
      await tx.timeSlotTask.deleteMany({ where: { slot: { ownerId, date: input.date, hour } } });
      await tx.timeSlot.upsert({
        where: { ownerId_date_hour: { ownerId, date: input.date, hour } },
        create: { ownerId, date: input.date, hour, kind: input.kind, note: '', planTaskId: null },
        update: { kind: input.kind, note: '', planTaskId: null }
      });
    }
    const rows = await tx.timeSlot.findMany({
      where: { ownerId, date: input.date, hour: { in: hours } },
      include: { tasks: true },
      orderBy: { hour: 'asc' }
    });
    return { date: input.date, slots: await toDTOs(tx, ownerId, rows) };
  });
}

export async function deleteTimeSlot(ownerId: string, id: string) {
  const result = await db.timeSlot.deleteMany({ where: { id, ownerId } });
  if (!result.count) fail('NOT_FOUND', '记录不存在或无权访问', 404);
  return { deleted: true };
}
