import { randomUUID } from 'node:crypto';
import { transact, type Tx } from '../db/index.js';
import { defaultDocumentName } from './filename-prefix.js';
import { today } from '../../../../packages/date/index.js';
import { createNodeIn, syncReferences } from './documents.js';
import { activeNodeIds, emptyContent, fail, json, ownedNode } from './common.js';
import { insertReference } from './tasks.js';
import type { EditorNode } from '../../../../packages/contracts/index.js';
export async function initialize(ownerId: string) {
  return transact(ownerId, async tx => {
    const setting = await tx.userSetting.findUnique({ where: { ownerId } }); if (setting?.initialized) return setting;
    const plan = await createNodeIn(tx, ownerId, { kind: 'folder', title: '每日计划' });
    const docs = await createNodeIn(tx, ownerId, { kind: 'folder', title: '文档' });
    await createNodeIn(tx, ownerId, { kind: 'folder', title: '随笔' });
    const dailyTemplate = await tx.template.create({ data: { ownerId, name: 'Daily Plan', blueprint: json({ type: 'doc', content: [{ type: 'recordGroup', attrs: { nodeId: randomUUID(), groupId: randomUUID(), presentation: 'todo' }, content: [] }, { type: 'paragraph' }] }), calendarDefault: true, recordsDefault:true, includeHabitsDefault: true } });
    await tx.viewPreference.create({data:{ownerId,contextKey:'daily-default-template',settings:{templateId:dailyTemplate.id}}});
    const plain = await tx.template.create({ data: { ownerId, name: '普通文档', blueprint: json(emptyContent()) } });
    await tx.folderSetting.update({ where: { nodeId: plan.id }, data: { templateEnabled: true, defaultTemplateId: dailyTemplate.id, prefixMode:'date' } });
    await tx.folderSetting.update({ where: { nodeId: docs.id }, data: { templateEnabled: true, defaultTemplateId: plain.id } });
    const user = await tx.user.findUniqueOrThrow({ where: { id: ownerId } });
    await tx.habitDefinition.createMany({ data: ['健身', '工作日报', '记账'].map(title => ({ ownerId, title, activeFrom: today(user.timezone) })) });
    return tx.userSetting.upsert({ where: { ownerId }, create: { ownerId, dailyPlanFolderId: plan.id, initialized: true }, update: { dailyPlanFolderId: plan.id, initialized: true } });
  });
}
export async function ensureHabitsIn(tx: Tx, ownerId: string, documentId: string) {
  await ownedNode(tx, ownerId, documentId);
  let doc = await tx.document.findUniqueOrThrow({ where: { nodeId: documentId }, include: { groups: true } });
  const index=await tx.dailyPlanIndex.findFirst({where:{ownerId,documentId}});const planDate=index?.recordDate;
  if (!doc.includeHabits || !planDate) return;
  const habits = await tx.habitDefinition.findMany({ where: { ownerId, enabled: true, deletedAt: null, activeFrom: { lte: planDate } } });
  let group = doc.groups[0];
  if (!group) {
    const content = structuredClone(doc.content) as unknown as EditorNode; const nodeId = randomUUID(); const groupId = randomUUID();
    content.content ??= []; content.content.push({ type: 'recordGroup', attrs: { nodeId, groupId, presentation: 'todo' } });
    await syncReferences(tx, ownerId, documentId, content); await tx.document.update({ where: { nodeId: documentId }, data: { version: { increment: 1 } } });
    doc = await tx.document.findUniqueOrThrow({ where: { nodeId: documentId }, include: { groups: true } }); group = doc.groups[0];
  }
  const exclusion=await tx.viewPreference.findUnique({where:{ownerId_contextKey:{ownerId,contextKey:`document-habit-exclusions:${documentId}`}}});
  const excluded=new Set((exclusion?.settings as {taskIds?:string[]}|undefined)?.taskIds??[]);
  for (const habit of habits) {
    const key = { ownerId, habitId: habit.id, recordDate: planDate! };
    let occurrence = await tx.habitOccurrence.findUnique({ where: { ownerId_habitId_recordDate: key } });
    if (occurrence?.suppressed) continue;
    if (!occurrence) {
      const task = await tx.task.create({ data: { ownerId, title: habit.title, recordDate: planDate, habitId: habit.id, habitTargetSnapshot: habit.targetMinutes, completionMode: habit.kind } });
      occurrence = await tx.habitOccurrence.create({ data: { ...key, taskId: task.id } });
      for (const name of habit.tags as string[]) { const tag = await tx.tag.upsert({ where: { ownerId_name: { ownerId, name } }, create: { ownerId, name }, update: {} }); await tx.taskTag.create({ data: { taskId: task.id, tagId: tag.id } }); }
    }
    if(occurrence.taskId&&excluded.has(occurrence.taskId))continue;
    if (occurrence.taskId && !(await tx.documentTask.findUnique({ where: { documentId_taskId: { documentId, taskId: occurrence.taskId } } }))) await insertReference(tx, ownerId, documentId, group.id, occurrence.taskId);
  }
}
export async function ensureDaily(ownerId: string, date: string, folderId?: string, requestedTemplateId?:string) {
 await initialize(ownerId);
 return transact(ownerId,tx=>ensureDailyIn(tx,ownerId,date,folderId,requestedTemplateId));
}
export async function ensureDailyIn(tx:Tx,ownerId:string,date:string,folderId?:string,requestedTemplateId?:string,replaceDeleted=false){
  const setting=await tx.userSetting.findUniqueOrThrow({where:{ownerId}});
  const folder=folderId??setting.dailyPlanFolderId;
  if(!folder)fail('NO_FOLDER','请在设置中选择每日计划文件夹');
  const node=await ownedNode(tx,ownerId,folder);if(node.kind!=='folder')fail('NOT_FOLDER','请选择文件夹');
  const folderSettings=await tx.folderSetting.findUniqueOrThrow({where:{nodeId:folder}});
  const defaultPreference=await tx.viewPreference.findUnique({where:{ownerId_contextKey:{ownerId,contextKey:'daily-default-template'}}});const defaultId=(defaultPreference?.settings as {templateId?:string}|undefined)?.templateId;
  const template=requestedTemplateId||defaultId?await tx.template.findFirst({where:{id:requestedTemplateId??defaultId,ownerId}}):await tx.template.findFirst({where:{ownerId,name:'Daily Plan'}});
  if(!template)fail('NO_TEMPLATE','每日模板不可用，请在设置中选择每日模板',404);
  const key={ownerId,templateId:template.id,recordDate:date};
  let index=await tx.dailyPlanIndex.findUnique({where:{ownerId_templateId_recordDate:key}});
  if(index&&replaceDeleted&&!(await activeNodeIds(tx,ownerId)).has(index.documentId)){await tx.dailyPlanIndex.delete({where:{ownerId_templateId_recordDate:key}});index=null;}
  if(index){await ownedNode(tx,ownerId,index.documentId);}
  else{
   const title=defaultDocumentName(template.name,date,folderSettings);
   const document=await createNodeIn(tx,ownerId,{kind:'document',parentId:folder,title,templateId:template.id,recordDate:date});
   index=await tx.dailyPlanIndex.create({data:{...key,folderId:folder,documentId:document.id}});
  }
  await ensureHabitsIn(tx,ownerId,index.documentId);
  return {documentId:index.documentId};
}
export async function suppressOccurrence(ownerId: string, taskId: string, restore = false) {
  return transact(ownerId, async tx => {
    const occurrence = await tx.habitOccurrence.findFirst({ where: { ownerId, OR: [{ id: taskId }, { taskId }] } });
    if (!occurrence) fail('NOT_FOUND', '习惯实例不存在', 404);
    await tx.habitOccurrence.update({ where: { id: occurrence.id }, data: { suppressed: !restore } });
    if (occurrence.taskId) await tx.task.update({ where: { id: occurrence.taskId }, data: { deletedAt: restore ? null : new Date() } }); return occurrence;
  });
}
export async function documentSettings(ownerId: string, id: string, input: { includeHabits?: boolean; calendarDefault?: boolean; recordsDefault?: boolean; groups?: { id: string; calendarEnabled?: boolean; recordsEnabled?: boolean }[] }) {
  return transact(ownerId, async tx => { await ownedNode(tx, ownerId, id); const { groups, ...patch } = input;
    if(input.calendarDefault!==undefined||input.recordsDefault!==undefined){const rule={...(input.calendarDefault!==undefined?{calendar:input.calendarDefault}:{}),...(input.recordsDefault!==undefined?{records:input.recordsDefault}:{})};await tx.nodeConnection.upsert({where:{nodeId:id},create:{nodeId:id,...rule},update:rule});}
    await tx.document.update({ where: { nodeId: id }, data: { ...patch, version: { increment: 1 } } });
    for (const g of groups ?? []) { const { id: groupId, ...values } = g; if (!(await tx.recordGroup.updateMany({ where: { id: groupId, documentId: id }, data: values })).count) fail('BAD_GROUP', '参与组不属于该文档'); }
    if (input.includeHabits) await ensureHabitsIn(tx, ownerId, id); return { saved: true };
  });
}
