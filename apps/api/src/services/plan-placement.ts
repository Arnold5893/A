import { randomUUID } from 'node:crypto';
import type { Tx } from '../db/index.js';
import type { EditorNode } from '../../../../packages/contracts/index.js';
import { fail, walk } from './common.js';
import { syncReferences } from './documents.js';
import { ensureDailyIn } from './daily.js';
import { rescheduleTimestamp } from '../../../../packages/date/index.js';
import { scopeWhere } from './scope.js';

export interface Placement { documentId: string; groupId: string; groupAttrs: EditorNode['attrs']; index: number; node: EditorNode }
export async function placementOf(tx: Tx, task: { id: string; dailyDocumentId: string | null }): Promise<Placement | null> {
  if (!task.dailyDocumentId) return null;
  const doc = await tx.document.findUnique({ where: { nodeId: task.dailyDocumentId } });
  if (!doc) return null;
  let result: Placement | null = null;
  walk(doc.content as unknown as EditorNode, group => {
    if (group.type !== 'recordGroup') return;
    const index = group.content?.findIndex(n => n.attrs?.taskId === task.id) ?? -1;
    if (index >= 0) result = { documentId: doc.nodeId, groupId: String(group.attrs?.groupId), groupAttrs: group.attrs, index, node: group.content![index] };
  });
  return result;
}
export async function detachPlacement(tx: Tx, ownerId: string, taskId: string, documentId: string) {
  const doc = await tx.document.findUnique({ where: { nodeId: documentId } });
  if(!doc)return;
  const content = structuredClone(doc.content) as unknown as EditorNode;
  walk(content, n => { if (n.type === 'recordGroup') n.content = n.content?.filter(c => c.attrs?.taskId !== taskId); });
  await syncReferences(tx, ownerId, documentId, content);
  await tx.document.update({ where: { nodeId: documentId }, data: { version: { increment: 1 } } });
}
export async function attachPlacement(tx: Tx, ownerId: string, documentId: string, taskId: string, previous?: Placement | null, exact = false) {
  const doc = await tx.document.findUniqueOrThrow({ where: { nodeId: documentId } });
  const content = structuredClone(doc.content) as unknown as EditorNode;
  const groups: EditorNode[] = []; walk(content, n => { if (n.type === 'recordGroup') groups.push(n); });
  let group = exact ? groups.find(g => g.attrs?.groupId === previous?.groupId) : groups.find(g => g.attrs?.groupId === doc.defaultGroupId) ?? groups[0];
  if (!group) {
    group = { type: 'recordGroup', attrs: exact && previous ? previous.groupAttrs : { nodeId: randomUUID(), groupId: randomUUID(), presentation: 'todo' }, content: [] };
    content.content ??= []; content.content.push(group, { type: 'paragraph' });
  }
  // Remove stale display of this identity before attaching it once.
  walk(content, n => { if (n.type === 'recordGroup') n.content = n.content?.filter(c => c.attrs?.taskId !== taskId); });
  group.content ??= [];
  group.content.splice(exact && previous ? Math.min(previous.index, group.content.length) : group.content.length, 0, previous?.node ?? { type: 'taskReference', attrs: { nodeId: randomUUID(), taskId } });
  await syncReferences(tx, ownerId, documentId, content);
  await tx.document.update({ where: { nodeId: documentId }, data: { version: { increment: 1 } } });
}
export async function relocateIn(tx: Tx, ownerId: string, task: { id: string; recordDate: string | null; dailyDocumentId: string | null; calendarOverride?: boolean | null; recordsOverride?: boolean | null }, date: string | null) {
  if (date === task.recordDate) return null;
  const placement = await placementOf(tx, task);
  const calendar = !!await tx.task.findFirst({ where: { AND: [{ id: task.id }, await scopeWhere(tx, ownerId, 'calendar')] } });
  const records = !!await tx.task.findFirst({ where: { AND: [{ id: task.id }, await scopeWhere(tx, ownerId, 'records')] } });
  if (task.dailyDocumentId) await detachPlacement(tx, ownerId, task.id, task.dailyDocumentId);
  let documentId: string | null = null;
  if (date) {
    documentId = (await ensureDailyIn(tx, ownerId, date, undefined, true, false)).documentId;
    await attachPlacement(tx, ownerId, documentId, task.id, placement);
  }
  await tx.task.update({ where: { id: task.id }, data: { dailyDocumentId: documentId, calendarOverride: null, recordsOverride: null,...(date===null?{directCalendar:calendar,directRecords:records}:{}) } });
  return documentId;
}
export async function changePlanDateIn(tx: Tx, ownerId: string, documentId: string, date: string) {
  const index = await tx.dailyPlanIndex.findFirst({ where: { ownerId, documentId } });
  if (!index) fail('NOT_DAILY_PLAN', '普通文档没有每日计划日期');
  if (index.recordDate === date) return;
  if (await tx.dailyPlanIndex.findUnique({ where: { ownerId_recordDate: { ownerId, recordDate: date } } })) fail('DATE_CONFLICT', '目标日期已有每日计划，请选择其他日期', 409);
  const tasks = await tx.task.findMany({ where: { ownerId, dailyDocumentId: documentId } });
  // One document changes date as a unit; unrelated references are not moved.
  await tx.dailyPlanIndex.update({ where: { ownerId_recordDate: { ownerId, recordDate: index.recordDate } }, data: { recordDate: date } });
  const user=await tx.user.findUniqueOrThrow({where:{id:ownerId}});
  for (const task of tasks) {
    await tx.task.update({ where: { id: task.id }, data: { recordDate: date, scheduledStart: task.scheduledStart ? rescheduleTimestamp(task.scheduledStart,index.recordDate,date,user.timezone) : null, scheduledEnd: task.scheduledEnd ? rescheduleTimestamp(task.scheduledEnd,index.recordDate,date,user.timezone) : null, version: { increment: 1 } } });
  }
  await tx.document.update({ where: { nodeId: documentId }, data: { version: { increment: 1 } } });
}
