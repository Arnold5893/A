import {db,type Tx} from '../db/index.js';
import {activeNodeIds,json} from './common.js';
import {syncReferences} from './documents.js';
import type {EditorNode} from '../../../../packages/contracts/index.js';
import {withoutMarkdownSource} from '../../../../packages/editor/project.js';
/** Compatibility metadata is derived from plan identity, never from user switches. */
export async function connectionTree(tx:Tx,ownerId:string){
 const plans=new Set((await tx.dailyPlanIndex.findMany({where:{ownerId},select:{documentId:true}})).map(plan=>plan.documentId));
 const nodes=await tx.node.findMany({where:{ownerId},select:{id:true,parentId:true,kind:true}});
 return nodes.map(node=>{const included=node.kind==='document'&&plans.has(node.id);return {...node,connections:{calendar:included,records:included,calendarOverride:null,recordsOverride:null}};});
}
export async function syncPlanMembership(tx:Tx,ownerId:string,rootId:string){
 const tree=await connectionTree(tx,ownerId),active=await activeNodeIds(tx,ownerId),selected=new Set([rootId]);let added=true;
 while(added){added=false;for(const node of tree)if(node.parentId&&selected.has(node.parentId)&&!selected.has(node.id)){selected.add(node.id);added=true;}}
 for(const node of tree){if(node.kind!=='document'||!selected.has(node.id)||!active.has(node.id))continue;
  const current=await tx.document.findUniqueOrThrow({where:{nodeId:node.id}}),content=structuredClone(current.content) as unknown as EditorNode;
  await tx.document.update({where:{nodeId:node.id},data:{calendarDefault:node.connections.calendar,recordsDefault:node.connections.records}});
  await syncReferences(tx,ownerId,node.id,content);
  await tx.recordGroup.updateMany({where:{documentId:node.id},data:{calendarEnabled:node.connections.calendar,recordsEnabled:node.connections.records}});
  const contentChanged=JSON.stringify(content)!==JSON.stringify(current.content);
  if(contentChanged)await tx.document.update({where:{nodeId:node.id},data:{content:json(withoutMarkdownSource(content)),version:{increment:1}}});
  else if(current.calendarDefault!==node.connections.calendar||current.recordsDefault!==node.connections.records)await tx.document.update({where:{nodeId:node.id},data:{version:{increment:1}}});
 }
}
export const readConnectionTree=(ownerId:string)=>connectionTree(db,ownerId);
