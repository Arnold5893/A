import { db, type Tx } from '../db/index.js';
import { activeNodeIds, fail } from './common.js';
import type { TaskDTO } from '../../../../packages/contracts/index.js';
import type { Prisma } from '../../generated/prisma/client.js';
export const taskInclude = { entries: true, tags: { include: { tag: true } } } as const;
export type TaskWithRelations = Prisma.TaskGetPayload<{ include: typeof taskInclude }>;
export async function scopeWhere(tx: Tx, ownerId: string, target: 'calendar' | 'records' | 'connected'): Promise<Prisma.TaskWhereInput> {
  const active = [...await activeNodeIds(tx, ownerId)];
  const exceptions=await tx.documentTask.findMany({where:{documentId:{in:active},task:{ownerId,OR:[{calendarOverride:{not:null}},{recordsOverride:{not:null}}]}},include:{task:{select:{dailyDocumentId:true,calendarOverride:true,recordsOverride:true}},group:{select:{calendarEnabled:true,recordsEnabled:true}}}});
  const membership = (kind:'calendar'|'records'): Prisma.TaskWhereInput => {
    const override=kind==='calendar'?'calendarOverride':'recordsOverride';
    const direct=kind==='calendar'?'directCalendar':'directRecords';
    const group=kind==='calendar'?{calendarEnabled:true}:{recordsEnabled:true};
    const independent=exceptions.filter(ref=>ref.documentId!==ref.task.dailyDocumentId&&(kind==='calendar'?ref.group.calendarEnabled:ref.group.recordsEnabled)).map(ref=>ref.taskId);
    return {OR:[{[direct]:true},{AND:[{[override]:true},{OR:[{dailyDocumentId:null,recordDate:null},{dailyDocumentId:{in:active}}]}]},{id:{in:independent}},{AND:[{[override]:null},{references:{some:{documentId:{in:active},group}}}]}]};
  };
  return { ownerId, deletedAt: null, ...(target==='connected'?{OR:[membership('calendar'),membership('records')]}:membership(target)) };
}
export async function toDTO(tx: Tx, task: TaskWithRelations, shared = false): Promise<TaskDTO> {
  const label = task.linkedDocumentId ? await tx.node.findFirst({ where: { id: task.linkedDocumentId, ownerId: task.ownerId }, select: { title: true } }) : null;
  const actualSeconds = task.entries.reduce((sum, e) => sum + (e.durationSeconds ?? 0), 0);
  const customValues = { ...(task.customValues as TaskDTO['customValues']) };
  if (shared) {
    const fields = await tx.customField.findMany({ where: { ownerId: task.ownerId, archivedAt: null } });
    for (const key of Object.keys(customValues)) {
      const field = fields.find(f => f.id === key);
      if (!field) { delete customValues[key]; continue; }
      if (field.type === 'relation' && typeof customValues[key] === 'string') {
        const node = await tx.node.findFirst({ where: { id: customValues[key] as string, ownerId: task.ownerId }, select: { title: true } });
        customValues[key] = node?.title ?? null;
      }
    }
  }
  const occurrence=task.habitId?await tx.habitOccurrence.findFirst({where:{ownerId:task.ownerId,taskId:task.id},select:{recordDate:true}}):null;
  return {
    ...(!shared?{dailyDocumentId:task.dailyDocumentId,calendarOverride:task.calendarOverride,recordsOverride:task.recordsOverride}:{}),originalDate:occurrence?.recordDate??null,
    id: task.id, title: task.title, recordDate: task.recordDate, scheduledStart: task.scheduledStart?.toISOString() ?? null, scheduledEnd: task.scheduledEnd?.toISOString() ?? null,
    estimatedMinutes: task.estimatedMinutes, estimatedRaw: task.estimatedRaw, completed: task.completed, progressPercent: task.progressPercent, actualSeconds,
    hasRecordedTime: task.entries.length > 0, unparsedTimeEntryCount: task.entries.filter(e => e.rawText !== null && e.durationSeconds === null).length, timeEntryCount: task.entries.length,
    reflection: task.reflection, tags: task.tags.map(t => ({ id: t.tagId, name: t.tag.name })), habitId: task.habitId, linkedDocumentLabel: label?.title ?? null,
    customValues, version: task.version,
    ...(!shared ? { linkedDocumentId: task.linkedDocumentId, directCalendar: task.directCalendar, directRecords: task.directRecords } : {}),
    entries: task.entries.map(e => ({ id: e.id, durationSeconds: e.durationSeconds, rawText: e.rawText, note: e.note, startedAt: e.startedAt?.toISOString() ?? null, endedAt: e.endedAt?.toISOString() ?? null }))
  };
}
export async function ownedTask(tx: Tx, ownerId: string, id: string) {
  const task = await tx.task.findFirst({ where: { id, ownerId, deletedAt: null }, include: taskInclude });
  if (!task) fail('NOT_FOUND', '事项不存在或无权访问', 404); return task;
}
export async function canReadRecords(tx: Tx, viewerId: string, ownerId: string) {
  if (viewerId === ownerId) return;
  const grant = await tx.shareGrant.findUnique({ where: { ownerId_viewerId: { ownerId, viewerId } } });
  if (!grant || grant.revokedAt) fail('FORBIDDEN', '共享已撤销或无权访问', 403);
}
export async function recordTask(tx: Tx, viewerId: string, taskId: string) {
  const task = await tx.task.findUnique({ where: { id: taskId } });
  if (!task) fail('NOT_FOUND', '事项不存在', 404);
  await canReadRecords(tx, viewerId, task.ownerId);
  const member = await tx.task.findFirst({ where: { AND: [{ id: taskId }, await scopeWhere(tx, task.ownerId, 'records')] }, include: taskInclude });
  if (!member) fail('FORBIDDEN', '事项未纳入总记录', 403); return member;
}
export async function queryTasks(ownerId: string, target: 'calendar' | 'records' | 'management', query: { start?: string; end?: string; cursor?: string; limit?: number; q?: string; completion?:'completed'|'pending'; hideHabits?: boolean; sort?: string; direction?: 'asc'|'desc' }, viewerId = ownerId) {
  await canReadRecords(db, viewerId, ownerId);
  const where: Prisma.TaskWhereInput = { AND: [target==='management'?{ownerId,deletedAt:null}:await scopeWhere(db, ownerId, target),
    ...(query.start || query.end ? [{ OR: [{ recordDate: null }, { recordDate: { gte: query.start, lte: query.end } }] }] : []),
    ...(query.q ? [{ OR: [{ title: { contains: query.q, mode: 'insensitive' as const } }, { reflection: { contains: query.q, mode: 'insensitive' as const } }, { tags: { some: { tag: { name: { contains: query.q, mode: 'insensitive' as const } } } } }] }] : []), ...(query.hideHabits ? [{ habitId: null }] : []),...(query.completion?[{completed:query.completion==='completed'}]:[])] };
  const preference=target==='records'&&!query.sort?await db.viewPreference.findUnique({where:{ownerId_contextKey:{ownerId:viewerId,contextKey:viewerId===ownerId?'records':`shared-${ownerId}`}}}):null;const manual=(preference?.settings as {rowOrder?:string[]}|undefined)?.rowOrder??[];
  const sort = query.sort ?? (target === 'records' ? manual.length?'__manual':'createdAt' : 'id'); const direction = query.direction ?? (sort==='__manual'?'asc':target === 'records' ? 'desc' : 'asc');
  const simple = ['createdAt','id','title','recordDate','estimatedMinutes','completed','progressPercent','reflection'].includes(sort);
  let items: TaskWithRelations[];
  if (simple) items = await db.task.findMany({ where, include: taskInclude, orderBy: [{ [sort]: direction }, ...(sort !== 'id' ? [{ id: 'asc' as const }] : [])], take: (query.limit ?? 50) + 1, ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}) });
  else {
    // Aggregate/custom sort stays server-side; only the selected page is serialized.
    const candidates = await db.task.findMany({ where, select: { id:true, customValues:true, linkedDocumentId:true, entries:{select:{durationSeconds:true}}, tags:{select:{tag:{select:{name:true}}}} } });
    const labels = sort === 'linkedDocumentLabel' ? new Map((await db.node.findMany({where:{ownerId},select:{id:true,title:true}})).map(n=>[n.id,n.title])) : new Map<string,string>();
    const value = (t: typeof candidates[number]): unknown => sort === '__manual' ? (manual.includes(t.id)?manual.indexOf(t.id):Number.MAX_SAFE_INTEGER) : sort === 'actualSeconds' ? t.entries.reduce((sum,e)=>sum+(e.durationSeconds??0),0) : sort === 'tags' ? t.tags.map(t=>t.tag.name).sort().join(',') : sort === 'linkedDocumentLabel' ? labels.get(t.linkedDocumentId??'')??'' : (t.customValues as Record<string,unknown>)[sort];
    candidates.sort((a,b)=>{const x=value(a),y=value(b);const compare=typeof x==='number'&&typeof y==='number'?x-y:String(x??'').localeCompare(String(y??''),'zh-CN',{numeric:true});return (direction==='desc'?-compare:compare)||a.id.localeCompare(b.id);});
    const offset = query.cursor ? candidates.findIndex(t=>t.id===query.cursor)+1 : 0;const ids=candidates.slice(offset,offset+(query.limit??50)+1).map(t=>t.id);
    const selected=await db.task.findMany({where:{id:{in:ids}},include:taskInclude});items=ids.map(id=>selected.find(t=>t.id===id)!);
  }
  const more = items.length > (query.limit ?? 50); if (more) items.pop();
  return { data: await Promise.all(items.map(t => toDTO(db, t, viewerId !== ownerId))), meta: { nextCursor: more ? items.at(-1)?.id : null, totalCount: await db.task.count({where}) } };
}
