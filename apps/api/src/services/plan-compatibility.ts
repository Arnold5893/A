import type { EditorNode } from '../../../../packages/contracts/index.js';
import { transact } from '../db/index.js';
import { activeNodeIds, json } from './common.js';
import { syncReferences } from './documents.js';
import { attachPlacement, detachPlacement } from './plan-placement.js';
import { ensureDailyIn } from './daily.js';
import { scopeWhere } from './scope.js';

/** Owner-serialized, atomic, repeatable repair. Never guess from document names. */
export async function repairPlanCompatibility(ownerId:string){
 return transact(ownerId,async tx=>{
  const contextKey='plan-compatibility-v1';
  const previous=await tx.viewPreference.findUnique({where:{ownerId_contextKey:{ownerId,contextKey}}});
  if(previous)return previous.settings;
  const warnings:{taskId?:string;documentId?:string;reason:string}[]=[];
  const active=[...await activeNodeIds(tx,ownerId)];
  const docs=await tx.document.findMany({where:{node:{ownerId,id:{in:active}}},include:{references:{include:{task:{include:{entries:true}}}}}});
  const plans=new Map((await tx.dailyPlanIndex.findMany({where:{ownerId}})).map(p=>[p.documentId,p.recordDate]));
  const migrate=new Map<string,{date:string|null;calendar:boolean;records:boolean;oldDocumentId:string}>();
  let converted=0;
  for(const doc of docs){
   const content=structuredClone(doc.content) as unknown as EditorNode;
   const refs=new Map(doc.references.map(r=>[r.taskId,r.task]));
   const affected=new Set<string>();const recoveredTitles=new Map<string,string>();let changed=false;
   const convert=(n:EditorNode)=>{
    if(n.type==='taskReference'&&!refs.has(String(n.attrs?.taskId)))warnings.push({documentId:doc.nodeId,taskId:String(n.attrs?.taskId),reason:'正文中的事项关联已失效，原内容保留，请核对来源'});
    if(n.type==='recordGroup'&&!plans.has(doc.nodeId)){
     n.type='taskList';delete n.attrs;n.content=(n.content??[]).map(ref=>{
      const id=String(ref.attrs?.taskId),task=refs.get(id);affected.add(id);
      if(!task){warnings.push({documentId:doc.nodeId,taskId:id,reason:'计划框引用已失效，原引用标识保留在正文'});return {type:'taskItem',attrs:{checked:false},content:[{type:'paragraph',content:[{type:'text',text:`[待修复引用 ${id}]`}]}]};}
      return {type:'taskItem',attrs:{checked:task.completed===true},content:[{type:'paragraph',content:task.title?[{type:'text',text:task.title}]:[]}]};
     });changed=true;converted++;
    }
    if((n.type==='taskItem'&&n.attrs?.taskId)||(n.type==='taskList'&&n.attrs?.groupId)){
     if(n.attrs?.taskId){const id=String(n.attrs.taskId);affected.add(id);const task=refs.get(id);const text=(n:EditorNode):string=>n.text??n.content?.map(text).join('')??'';const body=text(n.content?.find(c=>c.type==='paragraph')??{type:'paragraph'});if(task&&!task.title.trim()&&body.trim()){task.title=body;recoveredTitles.set(id,body);}}if(n.attrs){delete n.attrs.taskId;delete n.attrs.groupId;}changed=true;
    }
    n.content?.forEach(convert);
   };convert(content);
   for(const [id,title] of recoveredTitles)await tx.task.update({where:{id},data:{title,version:{increment:1}}});
   for(const id of affected){
    const task=refs.get(id);if(!task)continue;
    const calendar=!!await tx.task.findFirst({where:{AND:[{id},await scopeWhere(tx,ownerId,'calendar')]}});
    const records=!!await tx.task.findFirst({where:{AND:[{id},await scopeWhere(tx,ownerId,'records')]}});
    const old=migrate.get(id);migrate.set(id,{date:task.recordDate,calendar:calendar||!!old?.calendar,records:records||!!old?.records,oldDocumentId:doc.nodeId});
    if(!task.title.trim())warnings.push({taskId:id,documentId:doc.nodeId,reason:task.entries.length||task.completed||task.reflection?'空标题事项含有效数据，保留待修复':'空标题历史草稿，保留供检查，未批量删除'});
   }
   if(changed){await syncReferences(tx,ownerId,doc.nodeId,content);await tx.document.update({where:{nodeId:doc.nodeId},data:{version:{increment:1}}});}
  }
  for(const [id,item] of migrate){
   const task=await tx.task.findFirst({where:{id,ownerId}});if(!task||task.deletedAt)continue;
   await tx.task.update({where:{id},data:{directCalendar:task.directCalendar||item.calendar,directRecords:task.directRecords||item.records}});
   if(item.date){
    const {documentId}=await ensureDailyIn(tx,ownerId,item.date,undefined,true,false);
    if(task.dailyDocumentId&&task.dailyDocumentId!==documentId)await detachPlacement(tx,ownerId,id,task.dailyDocumentId);
    await attachPlacement(tx,ownerId,documentId,id);
    await tx.task.update({where:{id},data:{dailyDocumentId:documentId}});
   }else warnings.push({taskId:id,documentId:item.oldDocumentId,reason:'无可靠日期，已保留事项和连接，可在全部事项中管理'});
  }
  // Repair dated valid tasks with no known placement, retaining IDs and associations.
  const orphans=await tx.task.findMany({where:{ownerId,deletedAt:null,dailyDocumentId:null,recordDate:{not:null}}});
  for(const task of orphans){
   if(!task.title.trim()){warnings.push({taskId:task.id,reason:'空标题历史事项，保留待修复'});continue;}
   const {documentId}=await ensureDailyIn(tx,ownerId,task.recordDate!,undefined,true,false);
   const calendar=!!await tx.task.findFirst({where:{AND:[{id:task.id},await scopeWhere(tx,ownerId,'calendar')]}});
   const records=!!await tx.task.findFirst({where:{AND:[{id:task.id},await scopeWhere(tx,ownerId,'records')]}});
   await attachPlacement(tx,ownerId,documentId,task.id);
   await tx.task.update({where:{id:task.id},data:{dailyDocumentId:documentId,calendarOverride:task.calendarOverride??calendar,recordsOverride:task.recordsOverride??records}});
  }
  const blank=await tx.task.findMany({where:{ownerId,deletedAt:null,title:''},include:{entries:true,references:true}});
  for(const task of blank){if(warnings.some(w=>w.taskId===task.id))continue;const comments=await tx.comment.count({where:{ownerId,taskId:task.id}});warnings.push({taskId:task.id,reason:task.entries.length||task.completed||task.reflection||task.habitId||task.recordDate||comments||task.references.length?'空标题事项仍有关联或有效数据，保留待修复':'无标题历史草稿，已保留供核对'});}
  const report={converted,migrated:migrate.size,warnings};
  await tx.viewPreference.create({data:{ownerId,contextKey,settings:json(report)}});
  return report;
 });
}
