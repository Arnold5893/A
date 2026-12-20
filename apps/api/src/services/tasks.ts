import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { transact, type Tx, Prisma } from '../db/index.js';
import { taskPatch, recordDate, type EditorNode } from '../../../../packages/contracts/index.js';
import { fail, ownedNode, walk, json } from './common.js';
import { ownedTask, toDTO } from './scope.js';
import { placementOf, relocateIn, attachPlacement, detachPlacement, type Placement } from './plan-placement.js';
import { rescheduleTimestamp } from '../../../../packages/date/index.js';
import { parseDurationInput } from '../../../../packages/records/duration.js';
import { syncPlanMembership } from './connections.js';
import { formatInTimeZone } from 'date-fns-tz';
import { syncReferences } from './documents.js';
import { withoutMarkdownSource } from '../../../../packages/editor/project.js';
export const createTaskInput = z.object({ id: z.string().uuid().optional(), title: z.string().max(10000).transform(value=>value.trim()?value:''), recordDate: recordDate.nullable().optional(), scheduledStart:z.iso.datetime().optional(),scheduledEnd:z.iso.datetime().optional(),directCalendar: z.boolean().optional(), directRecords: z.boolean().optional(), documentId: z.string().uuid().optional(), groupId: z.string().uuid().optional(), nodeId: z.string().uuid().optional(), afterTaskId: z.string().uuid().optional(), expectedDocumentVersion: z.number().int().optional() }).strict().refine(input=>!!input.title.trim()||(input.directRecords===true&&!input.documentId&&!input.groupId),{message:'请输入事项标题',path:['title']});
export async function insertReference(tx: Tx, ownerId: string, documentId: string, groupId: string, taskId: string, nodeId: string = randomUUID(), afterTaskId?: string) {
  const doc = await tx.document.findUniqueOrThrow({ where: { nodeId: documentId } }); const content = structuredClone(doc.content) as unknown as EditorNode;
  let found = false; walk(content, n => { if (n.type === 'recordGroup' && n.attrs?.groupId === groupId) { n.content ??= []; if (!n.content.some(c => c.attrs?.taskId === taskId)){const index=afterTaskId?n.content.findIndex(c=>c.attrs?.taskId===afterTaskId):-1;n.content.splice(index>=0?index+1:n.content.length,0,{ type: 'taskReference', attrs: { nodeId, taskId } });} found = true; } });
  if (!found) fail('NO_GROUP', '请先插入并保存参与记录的待办组');
  await syncReferences(tx, ownerId, documentId, withoutMarkdownSource(content));
  await tx.document.update({ where: { nodeId: documentId }, data: { version: { increment: 1 } } });
}
export async function createTask(ownerId: string, raw: unknown) {
  const input = createTaskInput.parse(raw);
  return transact(ownerId, async tx => {
    if(input.id){const existing=await tx.task.findFirst({where:{id:input.id,ownerId}});if(existing){if(existing.title!==input.title)fail('IDEMPOTENCY_MISMATCH','事项标识已被使用');return toDTO(tx,await ownedTask(tx,ownerId,existing.id));}}
    if (input.documentId) { await ownedNode(tx, ownerId, input.documentId); const doc = await tx.document.findUniqueOrThrow({ where: { nodeId: input.documentId } }); if (input.expectedDocumentVersion !== doc.version) fail('VERSION_CONFLICT', '文档已更新，请重新载入', 409); if (!input.groupId) fail('NO_GROUP', '请选择参与记录组'); }
    const plan=input.documentId?await tx.dailyPlanIndex.findFirst({where:{ownerId,documentId:input.documentId}}):null;
    if(input.documentId&&!plan)fail('NOT_DAILY_PLAN','普通文档不能创建计划事项');
    if(input.scheduledEnd&&(!input.scheduledStart||Date.parse(input.scheduledEnd)<=Date.parse(input.scheduledStart)))fail('BAD_TIME','结束时间应晚于开始时间');
    const user=input.scheduledStart?await tx.user.findUniqueOrThrow({where:{id:ownerId},select:{timezone:true}}):null;
    const date=input.scheduledStart?formatInTimeZone(input.scheduledStart,user!.timezone,'yyyy-MM-dd'):input.recordDate===undefined?plan?.recordDate??null:input.recordDate;
    if(input.scheduledStart&&input.recordDate!==undefined&&input.recordDate!==date)fail('DATE_MISMATCH','开始时间应位于记录日期内');
    if(plan&&date!==plan.recordDate)fail('DATE_MISMATCH','事项日期必须与承接计划一致，请创建后使用改期操作');
    const task = await tx.task.create({ data: { id: input.id, ownerId, title: input.title, recordDate: date, scheduledStart:input.scheduledStart,scheduledEnd:input.scheduledEnd,dailyDocumentId:plan?.documentId, directCalendar: input.directCalendar ?? false, directRecords: input.directRecords ?? false } });
    if (input.documentId && input.groupId) await insertReference(tx, ownerId, input.documentId, input.groupId, task.id, input.nodeId, input.afterTaskId);
    if(!input.documentId&&date)await relocateIn(tx,ownerId,{...task,recordDate:null},date);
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
  const { expectedVersion, tags, customValues, clientMutationId, confirmClearDate, targetDocumentId, targetGroupId, targetPosition, ...patch } = taskPatch.parse(raw);
  const requestHash=createHash('sha256').update(JSON.stringify(raw)).digest('hex');
  return transact(ownerId, async tx => {
    if(clientMutationId){const prior=await tx.taskMutation.findUnique({where:{id:clientMutationId}});if(prior){if(prior.ownerId!==ownerId||prior.taskId!==id||(prior.snapshot as {requestHash?:string}).requestHash!==requestHash)fail('IDEMPOTENCY_MISMATCH','操作标识已被使用');return {...await toDTO(tx,await ownedTask(tx,ownerId,id)),undoToken:prior.id};}}
    const original = await ownedTask(tx, ownerId, id);
    if(original.version!==expectedVersion)fail('VERSION_CONFLICT','事项已更新，请刷新后重试',409);
    if(patch.title!==undefined&&!patch.title.trim())delete patch.title;
    const user=await tx.user.findUniqueOrThrow({where:{id:ownerId}});
    if(patch.scheduledStart)patch.recordDate=formatInTimeZone(new Date(patch.scheduledStart),user.timezone,'yyyy-MM-dd');
    if(patch.recordDate===null&&original.dailyDocumentId&&!confirmClearDate)fail('CONFIRM_CLEAR_DATE','清除日期将把事项移出每日计划，保留事项和原有连接，请确认');
    if(targetDocumentId){const target=await tx.dailyPlanIndex.findFirst({where:{ownerId,documentId:targetDocumentId}});if(!target)fail('NOT_DAILY_PLAN','只能移动到每日计划');await ownedNode(tx,ownerId,targetDocumentId);patch.recordDate=target.recordDate;}
    const dateChanged=patch.recordDate!==undefined&&patch.recordDate!==original.recordDate;
    const placementChanged=dateChanged||!!targetGroupId;
    const mutationId=placementChanged?(clientMutationId??randomUUID()):null;
    const before=placementChanged?{requestHash,directCalendar:original.directCalendar,directRecords:original.directRecords,recordDate:original.recordDate,scheduledStart:original.scheduledStart?.toISOString()??null,scheduledEnd:original.scheduledEnd?.toISOString()??null,dailyDocumentId:original.dailyDocumentId,calendarOverride:original.calendarOverride,recordsOverride:original.recordsOverride,placement:await placementOf(tx,original)}:null;
    const targetExisted=dateChanged&&patch.recordDate?await tx.dailyPlanIndex.findUnique({where:{ownerId_recordDate:{ownerId,recordDate:patch.recordDate}}}):null;
    if(dateChanged){
      if(patch.recordDate===null){patch.scheduledStart=null;patch.scheduledEnd=null;}
      else if(original.recordDate&&patch.recordDate){if(patch.scheduledStart===undefined&&original.scheduledStart)patch.scheduledStart=rescheduleTimestamp(original.scheduledStart,original.recordDate,patch.recordDate,user.timezone);if(patch.scheduledEnd===undefined&&original.scheduledEnd)patch.scheduledEnd=rescheduleTimestamp(original.scheduledEnd,original.recordDate,patch.recordDate,user.timezone);}
      await relocateIn(tx,ownerId,original,patch.recordDate!);
    }
    if(targetGroupId){
      const group=await tx.recordGroup.findFirst({where:{id:targetGroupId,documentId:targetDocumentId??original.dailyDocumentId??''}});if(!group)fail('NO_GROUP','目标计划框不存在');
      const current=await tx.task.findUniqueOrThrow({where:{id}});const previous=await placementOf(tx,current);
      if(current.dailyDocumentId)await detachPlacement(tx,ownerId,id,current.dailyDocumentId);
      const doc=await tx.document.findUniqueOrThrow({where:{nodeId:group.documentId}});let attrs:EditorNode['attrs'];walk(doc.content as unknown as EditorNode,n=>{if(n.type==='recordGroup'&&n.attrs?.groupId===targetGroupId)attrs=n.attrs;});
      await attachPlacement(tx,ownerId,group.documentId,id,{documentId:group.documentId,groupId:targetGroupId,groupAttrs:attrs,index:targetPosition??1000000,node:previous?.node??{type:'taskReference',attrs:{nodeId:randomUUID(),taskId:id}}},true);
      await tx.task.update({where:{id},data:{dailyDocumentId:group.documentId}});
    }
    if (patch.linkedDocumentId) await ownedNode(tx, ownerId, patch.linkedDocumentId);
    const start = patch.scheduledStart === undefined ? original.scheduledStart?.toISOString() : patch.scheduledStart; const end = patch.scheduledEnd === undefined ? original.scheduledEnd?.toISOString() : patch.scheduledEnd;
    if (start && end && new Date(end) <= new Date(start)) fail('BAD_TIME', '结束时间应晚于开始时间');
    if (customValues) await validateCustom(tx, ownerId, customValues);
    const count = await tx.task.updateMany({ where: { id, ownerId, version: expectedVersion }, data: { ...patch, ...(patch.completed!==undefined&&original.completionMode==='duration'?{completionMode:'manual'}:{}), ...(customValues ? { customValues: json(customValues) } : {}), ...(patch.completed !== undefined ? { completedAt: patch.completed ? new Date() : null } : {}), version: { increment: 1 } } });
    if (!count.count) fail('VERSION_CONFLICT', '事项已更新，请刷新后重试', 409);
    if (tags) { await tx.taskTag.deleteMany({ where: { taskId: id } }); for (const name of new Set(tags)) { const tag = await tx.tag.upsert({ where: { ownerId_name: { ownerId, name } }, create: { ownerId, name }, update: {} }); await tx.taskTag.create({ data: { taskId: id, tagId: tag.id } }); } }
    let createdTarget: {documentId:string;version:number;nodeUpdatedAt:string}|null=null;
    if(dateChanged&&patch.recordDate&&!targetExisted){const placed=await tx.task.findUniqueOrThrow({where:{id}});if(placed.dailyDocumentId){const doc=await tx.document.findUniqueOrThrow({where:{nodeId:placed.dailyDocumentId},include:{node:true}});createdTarget={documentId:doc.nodeId,version:doc.version,nodeUpdatedAt:doc.node.updatedAt.toISOString()};}}
    if(mutationId)await tx.taskMutation.create({data:{id:mutationId,ownerId,taskId:id,snapshot:json({...before,createdTarget}),resultVersion:expectedVersion+1}});
    return {...await toDTO(tx, await ownedTask(tx, ownerId, id)),...(mutationId?{undoToken:mutationId}:{})};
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
      // 纯文字时长不再入库：能解析就存秒数，解析不了直接报错，避免出现「0 分钟 · 有未解析用时」。
      // 明确给了秒数时以秒数为准，rawText 只是旧客户端的传输字段。
      if (input.durationSeconds == null && input.rawText !== undefined) {
        const parsed = parseDurationInput(input.rawText ?? '');
        if (parsed.error) fail('BAD_DURATION', parsed.error);
        data.durationSeconds = parsed.seconds;
      }
      if (input.durationSeconds !== undefined || input.rawText !== undefined) data.rawText = null;
      if (input.durationSeconds !== undefined || input.rawText !== undefined) { data.startedAt = null; data.endedAt = null; }
      else { const start = input.startedAt === undefined ? previous?.startedAt : input.startedAt; const end = input.endedAt === undefined ? previous?.endedAt : input.endedAt;
        if (start && end) { const seconds = (new Date(end).getTime() - new Date(start).getTime()) / 1000; if (seconds < 0) fail('BAD_DURATION', '结束时间不能早于开始时间'); data.durationSeconds = seconds; data.rawText = null; } }
      if (entryId) await tx.timeEntry.update({ where: { id: entryId }, data }); else await tx.timeEntry.create({ data });
    }
    await refreshDurationCompletion(tx, ownerId, taskId); return toDTO(tx, await ownedTask(tx, ownerId, taskId));
  });
}
const manualTimeInput = z.object({ durationSeconds: z.number().nonnegative().nullable().optional(), startedAt: z.iso.datetime().nullable().optional(), endedAt: z.iso.datetime().nullable().optional() }).strict();
/**
 * 实际用时只有「时长」和「起止时间」两种口径，一次只存一条。
 * 之前的「分段」既让合计难以对账，也让切换口径变成三步操作；这里统一成整体替换。
 */
export async function manualTime(ownerId: string, taskId: string, raw: unknown) {
  const input = manualTimeInput.parse(raw);
  return transact(ownerId, async tx => {
    await ownedTask(tx, ownerId, taskId);
    const ranged = input.startedAt != null || input.endedAt != null;
    if (ranged && (!input.startedAt || !input.endedAt)) fail('BAD_DURATION', '请同时填写开始和结束时间');
    const seconds = ranged ? (Date.parse(input.endedAt!) - Date.parse(input.startedAt!)) / 1000 : input.durationSeconds ?? null;
    if (seconds !== null && seconds < 0) fail('BAD_DURATION', '结束时间不能早于开始时间');
    await tx.timeEntry.deleteMany({ where: { taskId, ownerId } });
    if (seconds !== null) await tx.timeEntry.create({ data: { ownerId, taskId, durationSeconds: seconds, rawText: null, note: '', source: ranged ? 'manual-range' : 'manual-total', startedAt: ranged ? new Date(input.startedAt!) : null, endedAt: ranged ? new Date(input.endedAt!) : null } });
    await refreshDurationCompletion(tx, ownerId, taskId);
    return toDTO(tx, await ownedTask(tx, ownerId, taskId));
  });
}
async function refreshDurationCompletion(tx: Tx, ownerId: string, id: string) {
  const task = await ownedTask(tx, ownerId, id); const total = task.entries.reduce((sum, e) => sum + (e.durationSeconds ?? 0), 0);
  await tx.task.update({ where: { id }, data: { version: { increment: 1 }, ...(task.completionMode === 'duration' && task.habitTargetSnapshot != null ? { completed: total >= task.habitTargetSnapshot * 60 } : {}) } });
}
export async function manualDuration(ownerId: string, taskId: string, raw: string) {
  // 表格单元格与详情卡片走同一条路：直接替换实际用时，不再区分「第几段」。
  const parsed = parseDurationInput(raw);
  if (parsed.error) fail('BAD_DURATION', parsed.error);
  return manualTime(ownerId, taskId, { durationSeconds: parsed.seconds });
}

export async function undoTaskMutation(ownerId:string,token:string){
 return transact(ownerId,async tx=>{
  const mutation=await tx.taskMutation.findFirst({where:{id:token,ownerId}});
  if(!mutation)fail('NOT_FOUND','撤销记录不存在',404);
  if(mutation.undone)return toDTO(tx,await ownedTask(tx,ownerId,mutation.taskId));
  const task=await ownedTask(tx,ownerId,mutation.taskId);
  if(task.version!==mutation.resultVersion)fail('VERSION_CONFLICT','事项已有后续编辑，请刷新后处理，未覆盖其他修改',409);
  const snapshot=mutation.snapshot as unknown as {directCalendar?:boolean;directRecords?:boolean;recordDate:string|null;scheduledStart:string|null;scheduledEnd:string|null;dailyDocumentId:string|null;calendarOverride:boolean|null;recordsOverride:boolean|null;placement:Placement|null;createdTarget?:{documentId:string;version:number;nodeUpdatedAt:string}|null};
  if(task.dailyDocumentId)await detachPlacement(tx,ownerId,task.id,task.dailyDocumentId);
  if(snapshot.dailyDocumentId)await attachPlacement(tx,ownerId,snapshot.dailyDocumentId,task.id,snapshot.placement,true);
  const {placement:_,createdTarget,...stored}=snapshot;void _;const {requestHash:__,...patch}=stored as typeof stored&{requestHash?:string};void __;
  await tx.task.update({where:{id:task.id},data:{...patch,calendarOverride:null,recordsOverride:null,version:{increment:1}}});
  if(createdTarget){
    const doc=await tx.document.findUnique({where:{nodeId:createdTarget.documentId},include:{node:true,references:true}});
    let hasBody=false;if(doc)walk(doc.content as unknown as EditorNode,n=>{if(n.type==='text'&&n.text?.trim()||!['doc','paragraph','recordGroup'].includes(n.type))hasBody=true;});
    if(doc&&doc.version===createdTarget.version+1&&doc.node.updatedAt.toISOString()===createdTarget.nodeUpdatedAt&&!doc.references.length&&!hasBody&&!(await tx.node.count({where:{parentId:doc.nodeId}}))){await tx.dailyPlanIndex.deleteMany({where:{ownerId,documentId:doc.nodeId}});await tx.documentMutation.deleteMany({where:{documentId:doc.nodeId}});await tx.node.delete({where:{id:doc.nodeId}});}
  }
  await tx.taskMutation.update({where:{id:token},data:{undone:true}});
  return toDTO(tx,await ownedTask(tx,ownerId,task.id));
 });
}
export async function restoreTask(ownerId:string,id:string){
 return transact(ownerId,async tx=>{
  const task=await tx.task.findFirst({where:{id,ownerId}});if(!task)fail('NOT_FOUND','事项不存在',404);
  await tx.task.update({where:{id},data:{deletedAt:null,version:{increment:1}}});
  await tx.habitOccurrence.updateMany({where:{ownerId,taskId:id},data:{suppressed:false}});
  // 只把记录本身恢复是不够的：所属计划或上级文件夹仍在回收站时，记录不会重新出现在总记录里。
  const restoredNodeIds:string[]=[];
  const start=task.dailyDocumentId??task.linkedDocumentId;
  if(start){
   let node=await tx.node.findFirst({where:{ownerId,id:start},select:{id:true,parentId:true,deletedAt:true}});
   while(node){
    if(node.deletedAt){await tx.node.update({where:{id:node.id},data:{deletedAt:null}});restoredNodeIds.unshift(node.id);}
    const parentId=node.parentId;
    node=parentId?await tx.node.findFirst({where:{ownerId,id:parentId},select:{id:true,parentId:true,deletedAt:true}}):null;
   }
   for(const nodeId of restoredNodeIds)await syncPlanMembership(tx,ownerId,nodeId);
  }
  return {...await toDTO(tx,await ownedTask(tx,ownerId,id)),restoredNodeIds};
 });
}
