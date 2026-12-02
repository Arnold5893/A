import { transact } from '../db/index.js';
import { activeNodeIds, fail, ownedNode } from './common.js';
export async function permanentlyDeleteNode(ownerId:string,id:string){
 return transact(ownerId,async tx=>{
   await ownedNode(tx,ownerId,id,true);
   const active=await activeNodeIds(tx,ownerId);
   if(active.has(id))fail('NOT_IN_TRASH','只能永久删除回收站中的内容');
   const nodes=await tx.node.findMany({where:{ownerId},select:{id:true,parentId:true}});
   const ids:string[]=[];
   const collect=(parent:string)=>{ids.push(parent);for(const node of nodes)if(node.parentId===parent)collect(node.id);};
   collect(id);
   // Remove only these document sources. Shared tasks and their time entries are retained.
   await tx.documentMutation.deleteMany({where:{ownerId,documentId:{in:ids}}});
   await tx.importReceipt.deleteMany({where:{ownerId,documentId:{in:ids}}});
   const plans=await tx.dailyPlanIndex.findMany({where:{ownerId,documentId:{in:ids}}});
   for(const plan of plans){const contextKey=`daily-deleted:${plan.recordDate}`;await tx.viewPreference.upsert({where:{ownerId_contextKey:{ownerId,contextKey}},create:{ownerId,contextKey,settings:{deleted:true}},update:{settings:{deleted:true}}});}
   await tx.dailyPlanIndex.deleteMany({where:{ownerId,documentId:{in:ids}}});
   await tx.task.updateMany({where:{ownerId,dailyDocumentId:{in:ids}},data:{dailyDocumentId:null}});
   await tx.task.updateMany({where:{ownerId,linkedDocumentId:{in:ids}},data:{linkedDocumentId:null}});
   await tx.userSetting.updateMany({where:{ownerId,dailyPlanFolderId:{in:ids}},data:{dailyPlanFolderId:null}});
   for(const nodeId of ids.reverse())await tx.node.delete({where:{id:nodeId}});
   return {deletedIds:ids};
 });
}
