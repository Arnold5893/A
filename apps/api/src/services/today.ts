import { transact } from '../db/index.js';
import { activeNodeIds } from './common.js';
import { initialize, ensureDailyIn, ensureHabitsIn } from './daily.js';
import { today } from '../../../../packages/date/index.js';

// Dates belong to this index, never to a document property or its filename.
export async function resolveToday(ownerId:string,date:string,create=false){
 await initialize(ownerId);
 return transact(ownerId,async tx=>{
  const key={ownerId,recordDate:date};
  const index=await tx.dailyPlanIndex.findUnique({where:{ownerId_recordDate:key}});
  const active=await activeNodeIds(tx,ownerId);
  if(index&&active.has(index.documentId)){
   await ensureHabitsIn(tx,ownerId,index.documentId);
   return {documentId:index.documentId,reason:null,restoreNodeIds:[]};
  }
  const contextKey=`daily-deleted:${date}`;
  const tombstone=await tx.viewPreference.findUnique({where:{ownerId_contextKey:{ownerId,contextKey}}});
  const deleted=!!index||!!tombstone;
  if(!create){
   const user=await tx.user.findUniqueOrThrow({where:{id:ownerId}});
   if(deleted||date!==today(user.timezone)){
    const restoreNodeIds:string[]=[];
    if(index){let node=await tx.node.findFirst({where:{ownerId,id:index.documentId}});while(node){if(node.deletedAt)restoreNodeIds.unshift(node.id);node=node.parentId?await tx.node.findFirst({where:{ownerId,id:node.parentId}}):null;}}
    return {documentId:null,reason:deleted?'deleted' as const:'missing' as const,restoreNodeIds};
   }
  }
  const result=await ensureDailyIn(tx,ownerId,date,undefined,true);
  await tx.viewPreference.deleteMany({where:{ownerId,contextKey}});
  return {...result,reason:null,restoreNodeIds:[]};
 });
}
