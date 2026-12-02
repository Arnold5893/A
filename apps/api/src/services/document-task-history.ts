import { randomUUID } from 'node:crypto';
import type { Tx } from '../db/index.js';
import { fail } from './common.js';

/** Fact changes and reference changes share the document-save transaction. */
export async function syncTaskDeletionHistory(tx:Tx,ownerId:string,documentId:string,previous:Set<string>,current:Set<string>,explicit:string[],removedHabits:string[]){
 const deleted=[...new Set([...explicit,...removedHabits])];
 for(const id of deleted){
  if(current.has(id))fail('BAD_DELETE','删除的事项仍在文档中');
  const task=await tx.task.findFirst({where:{id,ownerId}});if(!task)fail('BAD_REFERENCE','事项不存在或无权访问');
  if(!previous.has(id)){
   const prior=await tx.taskMutation.findFirst({where:{ownerId,taskId:id,undone:false},orderBy:{createdAt:'desc'}});
   const snapshot=prior?.snapshot as {kind?:string;documentId?:string}|undefined;
   if(task.deletedAt&&snapshot?.kind==='document-delete'&&snapshot.documentId===documentId)continue;
   fail('BAD_DELETE','只能删除当前文档中的事项');
  }
  if(task.deletedAt)continue;
  await tx.task.update({where:{id},data:{deletedAt:new Date(),version:{increment:1}}});
  await tx.habitOccurrence.updateMany({where:{ownerId,taskId:id},data:{suppressed:true}});
  await tx.taskMutation.create({data:{id:randomUUID(),ownerId,taskId:id,resultVersion:task.version+1,snapshot:{kind:'document-delete',documentId}}});
 }
 for(const id of current){
  if(previous.has(id))continue;
  const task=await tx.task.findFirst({where:{id,ownerId}});if(!task?.deletedAt)continue;
  const mutation=await tx.taskMutation.findFirst({where:{ownerId,taskId:id,undone:false},orderBy:{createdAt:'desc'}});
  const snapshot=mutation?.snapshot as {kind?:string;documentId?:string}|undefined;
  if(!mutation||snapshot?.kind!=='document-delete'||snapshot.documentId!==documentId||mutation.resultVersion!==task.version)fail('VERSION_CONFLICT','事项已从其他入口删除或更新，未覆盖后续修改',409);
  await tx.task.update({where:{id},data:{deletedAt:null,version:{increment:1}}});
  await tx.habitOccurrence.updateMany({where:{ownerId,taskId:id},data:{suppressed:false}});
  await tx.taskMutation.update({where:{id:mutation.id},data:{undone:true}});
 }
}
