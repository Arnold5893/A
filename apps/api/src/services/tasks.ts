import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { transact, type Tx, Prisma } from '../db/index.js';
import { taskPatch, recordDate, type EditorNode } from '../../../../packages/contracts/index.js';
import { fail, ownedNode, walk, json } from './common.js';
import { ownedTask, toDTO } from './scope.js';
import { syncReferences } from './documents.js';
export const createTaskInput = z.object({ id: z.string().uuid().optional(), title: z.string().max(10000).default(''), recordDate: recordDate.nullable().optional(), directCalendar: z.boolean().optional(), directRecords: z.boolean().optional(), documentId: z.string().uuid().optional(), groupId: z.string().uuid().optional(), nodeId: z.string().uuid().optional(), expectedDocumentVersion: z.number().int().optional() }).strict();
export async function insertReference(tx: Tx, ownerId: string, documentId: string, groupId: string, taskId: string, nodeId: string = randomUUID()) {
  const doc = await tx.document.findUniqueOrThrow({ where: { nodeId: documentId } }); const content = structuredClone(doc.content) as unknown as EditorNode;
  let found = false; walk(content, n => { if (n.type === 'recordGroup' && n.attrs?.groupId === groupId) { n.content ??= []; if (!n.content.some(c => c.attrs?.taskId === taskId)) n.content.push({ type: 'taskReference', attrs: { nodeId, taskId } }); found = true; } });
  if (!found) fail('NO_GROUP', '请先插入并保存参与记录的待办组');
  await syncReferences(tx, ownerId, documentId, content);
  await tx.document.update({ where: { nodeId: documentId }, data: { content: json(content), version: { increment: 1 } } });
}
export async function createTask(ownerId: string, raw: unknown) {
  const input = createTaskInput.parse(raw);
  return transact(ownerId, async tx => {
    if (input.documentId) { await ownedNode(tx, ownerId, input.documentId); const doc = await tx.document.findUniqueOrThrow({ where: { nodeId: input.documentId } }); if (input.expectedDocumentVersion !== doc.version) fail('VERSION_CONFLICT', '文档已更新，请重新载入', 409); if (!input.groupId) fail('NO_GROUP', '请选择参与记录组'); }
    const task = await tx.task.create({ data: { id: input.id, ownerId, title: input.title, recordDate: input.recordDate, directCalendar: input.directCalendar ?? false, directRecords: input.directRecords ?? false } });
    if (input.documentId && input.groupId) await insertReference(tx, ownerId, input.documentId, input.groupId, task.id, input.nodeId);
    return toDTO(tx, await ownedTask(tx, ownerId, task.id));
  });
}
export async function referenceTask(ownerId:string,documentId:string,input:{taskId:string;groupId:string;expectedDocumentVersion:number}){
 return transact(ownerId,async tx=>{await ownedNode(tx,ownerId,documentId);await ownedTask(tx,ownerId,input.taskId);const doc=await tx.document.findUniqueOrThrow({where:{nodeId:documentId}});if(doc.version!==input.expectedDocumentVersion)fail('VERSION_CONFLICT','文档已更新，请重新载入',409);await insertReference(tx,ownerId,documentId,input.groupId,input.taskId);return {saved:true};});
}
async function validateCustom(tx: Tx, ownerId: string, values: Record<string, unknown>) {
  const fields = await tx.customField.findMany({ where: { ownerId, archivedAt: null } });
  for (const [id, value] of Object.entries(values)) {
    const field = fields.find(f => f.id === id); if (!field) fail('BAD_FIELD', '字段不存在'); if (value === null || value === '') continue;
    const schemas: Record<string, z.ZodType> = { text: z.string(), number: z.number(), date: recordDate, checkbox: z.boolean(), select: z.string(), multi: z.array(z.string()), url: z.url().refine(v => /^https?:/i.test(v)), relation: z.string().uuid() };
    if (!schemas[field.type]?.safeParse(value).success) fail('BAD_FIELD', `${field.name} 的值不合法`);
    if (field.type === 'relation') await ownedNode(tx, ownerId, String(value));
  }
}
export async function updateTask(ownerId: string, id: string, raw: unknown) {
  const { expectedVersion, tags, customValues, ...patch } = taskPatch.parse(raw);
  return transact(ownerId, async tx => {
    const original = await ownedTask(tx, ownerId, id);
    if (patch.linkedDocumentId) await ownedNode(tx, ownerId, patch.linkedDocumentId);
    const start = patch.scheduledStart === undefined ? original.scheduledStart?.toISOString() : patch.scheduledStart; const end = patch.scheduledEnd === undefined ? original.scheduledEnd?.toISOString() : patch.scheduledEnd;
    if (start && end && new Date(end) <= new Date(start)) fail('BAD_TIME', '结束时间应晚于开始时间');
    if (customValues) await validateCustom(tx, ownerId, customValues);
    const count = await tx.task.updateMany({ where: { id, ownerId, version: expectedVersion }, data: { ...patch, ...(patch.completed!==undefined&&original.completionMode==='duration'?{completionMode:'manual'}:{}), ...(customValues ? { customValues: json(customValues) } : {}), ...(patch.completed !== undefined ? { completedAt: patch.completed ? new Date() : null } : {}), version: { increment: 1 } } });
    if (!count.count) fail('VERSION_CONFLICT', '事项已更新，请刷新后重试', 409);
    if (tags) { await tx.taskTag.deleteMany({ where: { taskId: id } }); for (const name of new Set(tags)) { const tag = await tx.tag.upsert({ where: { ownerId_name: { ownerId, name } }, create: { ownerId, name }, update: {} }); await tx.taskTag.create({ data: { taskId: id, tagId: tag.id } }); } }
    return toDTO(tx, await ownedTask(tx, ownerId, id));
  });
}
export async function deleteTask(ownerId: string, id: string) {
  return transact(ownerId, async tx => { await ownedTask(tx, ownerId, id); await tx.habitOccurrence.updateMany({ where: { ownerId, taskId: id }, data: { suppressed: true } }); await tx.task.update({ where: { id }, data: { deletedAt: new Date(), version: { increment: 1 } } }); return { id }; });
}
const entryInput = z.object({ durationSeconds: z.number().nonnegative().nullable().optional(), rawText: z.string().max(200).nullable().optional(), note: z.string().max(10000).optional(), startedAt: z.iso.datetime().nullable().optional(), endedAt: z.iso.datetime().nullable().optional() }).strict();
export async function changeTime(ownerId: string, taskId: string, raw: unknown, entryId?: string, remove = false) {
  const input = remove ? {} : entryInput.parse(raw);
  return transact(ownerId, async tx => {
    await ownedTask(tx, ownerId, taskId);
    const previous = entryId ? await tx.timeEntry.findFirst({ where: { id: entryId, taskId, ownerId } }) : null;
    if (entryId && !previous) fail('NOT_FOUND', '用时分段不存在', 404);
    if (remove) await tx.timeEntry.delete({ where: { id: entryId } });
    else {
      const data: Prisma.TimeEntryUncheckedCreateInput = { ...input, ownerId, taskId };
      if (input.durationSeconds !== undefined || input.rawText !== undefined) { data.startedAt = null; data.endedAt = null; }
      else { const start = input.startedAt === undefined ? previous?.startedAt : input.startedAt; const end = input.endedAt === undefined ? previous?.endedAt : input.endedAt;
        if (start && end) { const seconds = (new Date(end).getTime() - new Date(start).getTime()) / 1000; if (seconds < 0) fail('BAD_DURATION', '结束时间不能早于开始时间'); data.durationSeconds = seconds; data.rawText = null; } }
      if (entryId) await tx.timeEntry.update({ where: { id: entryId }, data }); else await tx.timeEntry.create({ data });
    }
    await refreshDurationCompletion(tx, ownerId, taskId); return toDTO(tx, await ownedTask(tx, ownerId, taskId));
  });
}
async function refreshDurationCompletion(tx: Tx, ownerId: string, id: string) {
  const task = await ownedTask(tx, ownerId, id); const total = task.entries.reduce((sum, e) => sum + (e.durationSeconds ?? 0), 0);
  await tx.task.update({ where: { id }, data: { version: { increment: 1 }, ...(task.completionMode === 'duration' && task.habitTargetSnapshot != null ? { completed: total >= task.habitTargetSnapshot * 60 } : {}) } });
}
export async function manualDuration(ownerId: string, taskId: string, raw: string) {
  return transact(ownerId, async tx => {
    const task = await ownedTask(tx, ownerId, taskId); if (task.entries.length > 1) fail('OPEN_SEGMENTS', '已有多段用时，请在详情中编辑');
    const numeric = raw.trim() === '' ? null : Number(raw); if (numeric !== null && Number.isFinite(numeric) && numeric < 0) fail('BAD_DURATION', '时长不能为负');
    if (raw.trim() === '') await tx.timeEntry.deleteMany({ where: { taskId, ownerId } });
    else { const data = { ownerId, taskId, durationSeconds: numeric !== null && Number.isFinite(numeric) ? numeric * 60 : null, rawText: numeric !== null && Number.isFinite(numeric) ? null : raw, source: 'manual-total', startedAt: null, endedAt: null }; if (task.entries[0]) await tx.timeEntry.update({ where: { id: task.entries[0].id }, data }); else await tx.timeEntry.create({ data }); }
    await refreshDurationCompletion(tx, ownerId, taskId); return toDTO(tx, await ownedTask(tx, ownerId, taskId));
  });
}
