import { recordProperty, compareRecordValues, type SortValue } from '../../../../packages/records/sorting.js';
import { db, type Tx } from '../db/index.js';
import { activeNodeIds, fail } from './common.js';
import type { FieldDTO, TaskDTO } from '../../../../packages/contracts/index.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { shiftDay, timestamp } from '../../../../packages/date/index.js';
export const taskInclude = { entries: true, tags: { include: { tag: true } } } as const;
export type TaskWithRelations = Prisma.TaskGetPayload<{ include: typeof taskInclude }>;
export async function scopeWhere(tx: Tx, ownerId: string, target: 'calendar' | 'records'): Promise<Prisma.TaskWhereInput> {
  const active = [...await activeNodeIds(tx, ownerId)];
  const plans=(await tx.dailyPlanIndex.findMany({where:{ownerId,documentId:{in:active}},select:{documentId:true}})).map(plan=>plan.documentId);
  const direct=target==='calendar'?'directCalendar':'directRecords';
  return {ownerId,deletedAt:null,OR:[{[direct]:true},{references:{some:{documentId:{in:plans}}}}]};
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
    estimatedMinutes: task.estimatedMinutes, estimatedRaw: task.estimatedRaw, completed: task.completed, actualSeconds,
    hasRecordedTime: task.entries.length > 0, unparsedTimeEntryCount: task.entries.filter(e => e.rawText !== null && e.durationSeconds === null).length, timeEntryCount: task.entries.length,
    reflectionComplete:true,reflection: task.reflection, tags: task.tags.map(t => ({ id: t.tagId, name: t.tag.name })), habitId: task.habitId, linkedDocumentLabel: label?.title ?? null,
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
export async function queryTasks(ownerId: string, target: 'calendar' | 'records', query: { start?: string; end?: string; cursor?: string; limit?: number; q?: string; completion?:'completed'|'pending'; hideHabits?: boolean;fullReflection?:boolean; sort?: string; direction?: 'asc'|'desc' }, viewerId = ownerId) {
  await canReadRecords(db, viewerId, ownerId);
  let dateFilter:Prisma.TaskWhereInput|undefined;
  if(query.start||query.end){
    const byRecord:Prisma.TaskWhereInput={OR:[{recordDate:null},{recordDate:{gte:query.start,lte:query.end}}]};
    if(target==='calendar'){
      const owner=await db.user.findUniqueOrThrow({where:{id:ownerId},select:{timezone:true}});
      const start=query.start?new Date(timestamp(query.start,'00:00',owner.timezone)):undefined;
      const end=query.end?new Date(timestamp(shiftDay(query.end,1),'00:00',owner.timezone)):undefined;
      dateFilter={OR:[byRecord,{scheduledStart:{not:null,lt:end},scheduledEnd:{gt:start}}]};
    }else dateFilter={recordDate:{gte:query.start,lte:query.end}};
  }
  const where: Prisma.TaskWhereInput = { AND: [await scopeWhere(db, ownerId, target),
    ...(dateFilter?[dateFilter]:[]),
    ...(query.q ? [{ OR: [{ title: { contains: query.q, mode: 'insensitive' as const } }, { reflection: { contains: query.q, mode: 'insensitive' as const } }, { tags: { some: { tag: { name: { contains: query.q, mode: 'insensitive' as const } } } } }] }] : []), ...(query.hideHabits ? [{ habitId: null }] : []),...(query.completion?[query.completion==='completed'?{completed:true}:{OR:[{completed:false},{completed:null}]}]:[])] };
  const preference=target==='records'&&!query.sort?await db.viewPreference.findUnique({where:{ownerId_contextKey:{ownerId:viewerId,contextKey:viewerId===ownerId?'records':`shared-${ownerId}`}}}):null;const manual=(preference?.settings as {rowOrder?:string[]}|undefined)?.rowOrder??[];
  const sort = query.sort ?? (target === 'records' ? manual.length?'__manual':'recordDate' : 'id'); const direction = query.direction ?? 'asc';
  const fields=await db.customField.findMany({where:{ownerId,archivedAt:null}});
  const property=recordProperty(sort,fields as FieldDTO[]);
  const internal=['createdAt','id','__manual'].includes(sort);
  if(!property&&!internal)fail('BAD_SORT','排序属性不存在或已删除');
  let items:TaskWithRelations[];
  if(['createdAt','id','recordDate','completed'].includes(sort))items=await db.task.findMany({where,include:taskInclude,orderBy:[{[sort]:['recordDate','completed'].includes(sort)?{sort:direction,nulls:'last'}:direction},...(sort==='recordDate'?[{scheduledStart:{sort:direction,nulls:'last' as const}},{createdAt:direction}]:[]),...(sort!=='id'?[{id:'asc' as const}]:[])],take:(query.limit??50)+1,...(query.cursor?{cursor:{id:query.cursor},skip:1}:{})});
  else {
    // A single server-side comparator orders all matching IDs before pagination.
    // Only projected sort values are loaded here; full task DTOs are loaded for the selected page.
    const candidates=await db.task.findMany({where,select:{id:true,title:true,recordDate:true,scheduledStart:true,createdAt:true,estimatedMinutes:true,estimatedRaw:true,completed:true,reflection:true,customValues:true,linkedDocumentId:true,entries:{select:{durationSeconds:true,rawText:true}},tags:{select:{tag:{select:{name:true}}}}}});
    const relation=property?.kind==='relation';
    const labels=relation?new Map((await db.node.findMany({where:{ownerId},select:{id:true,title:true}})).map(node=>[node.id,node.title])):new Map<string,string>();
    const value=(task:typeof candidates[number]):SortValue=>{
      if(sort==='__manual')return {value:manual.includes(task.id)?manual.indexOf(task.id):Number.MAX_SAFE_INTEGER};
      if(sort==='actualSeconds'){
        const parsed=task.entries.filter(entry=>entry.durationSeconds!==null);if(parsed.length)return {value:parsed.reduce((sum,entry)=>sum+entry.durationSeconds!,0)};
        const raw=task.entries.map(entry=>entry.rawText?.trim()).filter(Boolean).join(', ');return {value:raw||null,unparsed:!!raw};
      }
      if(sort==='estimatedMinutes')return task.estimatedMinutes!==null?{value:task.estimatedMinutes}:{value:task.estimatedRaw,unparsed:!!task.estimatedRaw?.trim()};
      if(sort==='tags')return {value:task.tags.map(tag=>tag.tag.name)};
      if(sort==='linkedDocumentLabel')return {value:labels.get(task.linkedDocumentId??'')};
      if(['title','recordDate','completed','reflection'].includes(sort))return {value:task[sort as 'title'|'recordDate'|'completed'|'reflection']};
      const custom=(task.customValues as TaskDTO['customValues'])[sort];
      if(relation)return {value:typeof custom==='string'?labels.get(custom):null};
      return {value:custom as SortValue['value']};
    };
    candidates.sort((a,b)=>compareRecordValues(value(a),value(b),property??{kind:'number',label:'手动顺序'},direction==='desc')||(sort==='__manual'?(compareRecordValues({value:a.recordDate},{value:b.recordDate},{kind:'date',label:''},false)||compareRecordValues({value:a.scheduledStart?.getTime()},{value:b.scheduledStart?.getTime()},{kind:'number',label:''},false)||a.createdAt.getTime()-b.createdAt.getTime()):0)||a.id.localeCompare(b.id));
    const offset=query.cursor?candidates.findIndex(task=>task.id===query.cursor)+1:0;const ids=candidates.slice(offset,offset+(query.limit??50)+1).map(task=>task.id);
    const selected=await db.task.findMany({where:{id:{in:ids}},include:taskInclude});items=ids.map(id=>selected.find(task=>task.id===id)!);
  }
  const more = items.length > (query.limit ?? 50); if (more) items.pop();
  // 行内讨论入口需要「有几条」，一次 groupBy 足够，不必给每行单查。
  const comments=new Map((await db.comment.groupBy({by:['taskId'],where:{ownerId,taskId:{in:items.map(t=>t.id)},deletedAt:null},_count:{_all:true}})).map(row=>[row.taskId,row._count._all]));
  return { data: await Promise.all(items.map(async t=>{const dto=await toDTO(db,t,viewerId!==ownerId);if(!query.fullReflection&&dto.reflection&&(dto.reflection.includes('data:image/')||dto.reflection.length>100000)){dto.reflectionComplete=false;dto.reflection=dto.reflection.replace(/data:image\/[a-z]+;base64,[A-Za-z0-9+/=]+/g,'[图片]').slice(0,1000);}return {...dto,commentCount:comments.get(t.id)??0};})), meta: { nextCursor: more ? items.at(-1)?.id : null, totalCount: await db.task.count({where}) } };
}
