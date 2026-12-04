import { randomUUID } from 'node:crypto';
import { transact, type Tx } from '../db/index.js';
import { defaultDocumentName } from './filename-prefix.js';
import { today } from '../../../../packages/date/index.js';
import { createNodeIn, syncReferences } from './documents.js';
import { activeNodeIds, fail, ownedNode, json, walk } from './common.js';
import { applyConnections } from './connections.js';
import { insertReference } from './tasks.js';
import type { EditorNode } from '../../../../packages/contracts/index.js';
export async function initialize(ownerId: string) {
  return transact(ownerId, async tx => {
    const setting = await tx.userSetting.findUnique({ where: { ownerId } }); if (setting?.initialized) return setting;
    const plan = await createNodeIn(tx, ownerId, { kind: 'folder', title: '每日计划' });
    await createNodeIn(tx, ownerId, { kind: 'folder', title: '文档' });
    await createNodeIn(tx, ownerId, { kind: 'folder', title: '随笔' });
    await tx.folderSetting.update({ where: { nodeId: plan.id }, data: { prefixMode: 'date' } });
    const user = await tx.user.findUniqueOrThrow({ where: { id: ownerId } });
    await tx.habitDefinition.createMany({ data: ['健身', '工作日报', '记账'].map(title => ({ ownerId, title, activeFrom: today(user.timezone) })) });
    return tx.userSetting.upsert({ where: { ownerId }, create: { ownerId, dailyPlanFolderId: plan.id, initialized: true }, update: { dailyPlanFolderId: plan.id, initialized: true } });
  });
}
export async function ensureHabitsIn(tx: Tx, ownerId: string, documentId: string) {
  await ownedNode(tx, ownerId, documentId);
  let doc = await tx.document.findUniqueOrThrow({ where: { nodeId: documentId }, include: { groups: true } });
  const index=await tx.dailyPlanIndex.findFirst({where:{ownerId,documentId}});const planDate=index?.recordDate;
  if (!doc.includeHabits || !planDate) return {added:0};
  const habits = (await tx.habitDefinition.findMany({ where: { ownerId, enabled: true, deletedAt: null, activeFrom: { lte: planDate }, OR:[{activeUntil:null},{activeUntil:{gte:planDate}}] } })).filter(h=>(h.daysOfWeek as number[]).includes(new Date(`${planDate}T12:00:00Z`).getUTCDay()));
  if(!habits.length)return {added:0};
  const exclusionsBefore=await tx.viewPreference.findUnique({where:{ownerId_contextKey:{ownerId,contextKey:`document-habit-exclusions:${documentId}`}}});
  const excludedBefore=new Set((exclusionsBefore?.settings as {taskIds?:string[]}|undefined)?.taskIds??[]);
  const existingOccurrences=await tx.habitOccurrence.findMany({where:{ownerId,recordDate:planDate}});
  const existingTasks=await tx.task.findMany({where:{ownerId,id:{in:existingOccurrences.flatMap(o=>o.taskId?[o.taskId]:[])}}});
  if(habits.every(h=>{const o=existingOccurrences.find(o=>o.habitId===h.id);if(!o)return false;const task=existingTasks.find(t=>t.id===o.taskId);return o.suppressed||!task||task.deletedAt||task.recordDate!==planDate||excludedBefore.has(task.id);}))return {added:0};
  const recordGroups=new Set<string>();const findGroups=(node:EditorNode)=>{if(node.type==='recordGroup')recordGroups.add(String(node.attrs?.groupId));for(const child of node.content??[])findGroups(child);};findGroups(doc.content as unknown as EditorNode);
  let group = doc.groups.find(group=>recordGroups.has(group.id));
  if (!group) {
    const content = structuredClone(doc.content) as unknown as EditorNode; const nodeId = randomUUID(); const groupId = randomUUID();
    content.content ??= []; content.content.push({ type: 'recordGroup', attrs: { nodeId, groupId, presentation: 'todo' } });
    await syncReferences(tx, ownerId, documentId, content); await tx.document.update({ where: { nodeId: documentId }, data: { version: { increment: 1 } } });
    doc = await tx.document.findUniqueOrThrow({ where: { nodeId: documentId }, include: { groups: true } }); group = doc.groups.find(group=>group.id===groupId);
  }
  if(!group)fail('NO_GROUP','习惯参与组未能创建，请重试');
  const exclusion=await tx.viewPreference.findUnique({where:{ownerId_contextKey:{ownerId,contextKey:`document-habit-exclusions:${documentId}`}}});
  const excluded=new Set((exclusion?.settings as {taskIds?:string[]}|undefined)?.taskIds??[]);
  let added=0;
  for (const habit of habits) {
    const key: {ownerId:string;habitId:string;recordDate:string} = { ownerId, habitId: habit.id, recordDate: planDate! };
    let occurrence = await tx.habitOccurrence.findUnique({ where: { ownerId_habitId_recordDate: key } });
    if (occurrence?.suppressed) continue;
    if (occurrence?.taskId) {
      const execution=await tx.task.findUnique({where:{id:occurrence.taskId}});
      if(!execution||execution.deletedAt||execution.recordDate!==planDate)continue;
    }
    if (!occurrence) {
      const task = await tx.task.create({ data: { ownerId, title: habit.title, recordDate: planDate, habitId: habit.id, habitTargetSnapshot: habit.targetMinutes, estimatedMinutes: habit.kind === 'duration' ? habit.targetMinutes : null, completionMode: habit.kind, dailyDocumentId: documentId } });
      occurrence = await tx.habitOccurrence.create({ data: { ...key, taskId: task.id } });
      for (const name of habit.tags as string[]) { const tag = await tx.tag.upsert({ where: { ownerId_name: { ownerId, name } }, create: { ownerId, name }, update: {} }); await tx.taskTag.create({ data: { taskId: task.id, tagId: tag.id } }); }
    }
    if(occurrence.taskId&&excluded.has(occurrence.taskId))continue;
    if (occurrence.taskId && !(await tx.documentTask.findUnique({ where: { documentId_taskId: { documentId, taskId: occurrence.taskId } } }))) {await insertReference(tx, ownerId, documentId, group.id, occurrence.taskId);await tx.task.updateMany({where:{id:occurrence.taskId,ownerId,dailyDocumentId:null},data:{dailyDocumentId:documentId}});added++;}
  }
  return {added};
}

async function removePlanHabitReferences(tx:Tx,ownerId:string,documentId:string,planDate:string){
 const references=await tx.documentTask.findMany({where:{documentId},select:{taskId:true}});
 const occurrences=await tx.habitOccurrence.findMany({where:{ownerId,recordDate:planDate,taskId:{in:references.map(ref=>ref.taskId)}},select:{taskId:true}});
 const removeIds=new Set(occurrences.map(item=>item.taskId));
 if(!removeIds.size)return 0;
 const doc=await tx.document.findUniqueOrThrow({where:{nodeId:documentId}}),content=structuredClone(doc.content) as unknown as EditorNode;
 const remove=(node:EditorNode)=>{if(node.content)node.content=node.content.filter(child=>!((child.type==='taskReference'||child.type==='taskItem')&&removeIds.has(String(child.attrs?.taskId))));for(const child of node.content??[])remove(child);};
 remove(content);
 if(!content.content?.length)content.content=[{type:'paragraph'}];
 // Only detach this document's references. Occurrences, task facts, time and other sources survive.
 await syncReferences(tx,ownerId,documentId,content);
 await tx.task.updateMany({where:{ownerId,dailyDocumentId:documentId,id:{in:[...removeIds].filter((id):id is string=>!!id)}},data:{dailyDocumentId:null}});
 return removeIds.size;
}
export async function ensureDaily(ownerId: string, date: string, folderId?: string) {
 await initialize(ownerId);
 return transact(ownerId,tx=>ensureDailyIn(tx,ownerId,date,folderId));
}
export async function ensureDailyIn(tx:Tx,ownerId:string,date:string,folderId?:string,replaceDeleted=false, populateHabits=true){
  const setting=await tx.userSetting.findUniqueOrThrow({where:{ownerId}});
  const folder=folderId??setting.dailyPlanFolderId;
  if(!folder)fail('NO_FOLDER','请在设置中选择每日计划文件夹');
  const node=await ownedNode(tx,ownerId,folder);if(node.kind!=='folder')fail('NOT_FOLDER','请选择文件夹');
  const folderSettings=await tx.folderSetting.findUniqueOrThrow({where:{nodeId:folder}});
  const key={ownerId,recordDate:date};
  let index=await tx.dailyPlanIndex.findUnique({where:{ownerId_recordDate:key}});
  if(index&&replaceDeleted&&!(await activeNodeIds(tx,ownerId)).has(index.documentId)){await tx.dailyPlanIndex.delete({where:{ownerId_recordDate:key}});index=null;}
  if(index){await ownedNode(tx,ownerId,index.documentId);}
  else{
   const title=defaultDocumentName(null,date,folderSettings);
   const document=await createNodeIn(tx,ownerId,{kind:'document',parentId:folder,title});
   await tx.document.update({where:{nodeId:document.id},data:{includeHabits:populateHabits,calendarBase:true,recordsBase:true,calendarDefault:true,recordsDefault:true}});
   await syncReferences(tx,ownerId,document.id,{type:'doc',content:[{type:'recordGroup',attrs:{nodeId:randomUUID(),groupId:randomUUID(),presentation:'todo'},content:[]},{type:'paragraph'}]});
   await applyConnections(tx,ownerId,document.id);
   index=await tx.dailyPlanIndex.create({data:{...key,folderId:folder,documentId:document.id}});
  }
  if(populateHabits)await ensureHabitsIn(tx,ownerId,index.documentId);
  return {documentId:index.documentId};
}
export async function suppressOccurrence(ownerId: string, taskId: string, restore = false) {
  return transact(ownerId, async tx => {
    const occurrence = await tx.habitOccurrence.findFirst({ where: { ownerId, OR: [{ id: taskId }, { taskId }] } });
    if (!occurrence) fail('NOT_FOUND', '习惯实例不存在', 404);
    await tx.habitOccurrence.update({ where: { id: occurrence.id }, data: { suppressed: !restore } });
    if (occurrence.taskId) await tx.task.update({ where: { id: occurrence.taskId }, data: { deletedAt: restore ? null : new Date(), version:{increment:1} } }); return occurrence;
  });
}
export async function documentSettings(ownerId: string, id: string, input: { defaultGroupId?: string; includeHabits?: boolean; calendarDefault?: boolean; recordsDefault?: boolean; groups?: { id: string; calendarEnabled?: boolean; recordsEnabled?: boolean }[] }) {
  return transact(ownerId, async tx => { await ownedNode(tx, ownerId, id); const { groups, ...patch } = input;if(input.defaultGroupId&&!await tx.recordGroup.findFirst({where:{id:input.defaultGroupId,documentId:id}}))fail('NO_GROUP','默认计划框不属于当前文档');
    const plan=input.includeHabits!==undefined?await tx.dailyPlanIndex.findFirst({where:{ownerId,documentId:id}}):null;
    if(input.includeHabits&&!plan)fail('NOT_DAILY_PLAN','普通文档不支持加入习惯，请在每日计划中操作');
    if(input.calendarDefault!==undefined||input.recordsDefault!==undefined){const rule={...(input.calendarDefault!==undefined?{calendar:input.calendarDefault}:{}),...(input.recordsDefault!==undefined?{records:input.recordsDefault}:{})};await tx.nodeConnection.upsert({where:{nodeId:id},create:{nodeId:id,...rule},update:rule});}
    await tx.document.update({ where: { nodeId: id }, data: { ...patch, version: { increment: 1 } } });
    for (const g of groups ?? []) { const { id: groupId, ...values } = g; if (!(await tx.recordGroup.updateMany({ where: { id: groupId, documentId: id }, data: values })).count) fail('BAD_GROUP', '参与组不属于该文档'); }
    if(groups?.length){const doc=await tx.document.findUniqueOrThrow({where:{nodeId:id}});const content=structuredClone(doc.content) as unknown as EditorNode;walk(content,n=>{if(n.type==='recordGroup'){const patch=groups.find(g=>g.id===n.attrs?.groupId);if(patch)n.attrs={...n.attrs,...(patch.calendarEnabled!==undefined?{calendarEnabled:patch.calendarEnabled}:{}),...(patch.recordsEnabled!==undefined?{recordsEnabled:patch.recordsEnabled}:{})};}});await tx.document.update({where:{nodeId:id},data:{content:json(content)}});}
    const habitChanges={added:0,removed:0};
    if(input.includeHabits===false&&plan)habitChanges.removed=await removePlanHabitReferences(tx,ownerId,id,plan.recordDate);
    if(input.includeHabits===true)habitChanges.added=(await ensureHabitsIn(tx,ownerId,id)).added;
    return { saved: true,habitChanges };
  });
}
