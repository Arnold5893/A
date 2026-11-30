import { db, transact, type Tx } from '../db/index.js';
import { activeNodeIds, json, ownedNode } from './common.js';
import { syncReferences } from './documents.js';
import type { EditorNode } from '../../../../packages/contracts/index.js';
export async function connectionTree(tx:Tx,ownerId:string){
 const nodes=await tx.node.findMany({where:{ownerId},include:{document:{select:{calendarBase:true,recordsBase:true}},connection:true}});const map=new Map(nodes.map(node=>[node.id,node]));
 return nodes.map(node=>{const resolve=(key:'calendar'|'records')=>{let current:typeof node|undefined=node;const seen=new Set<string>();while(current&&!seen.has(current.id)){seen.add(current.id);const value=current.connection?.[key];if(typeof value==='boolean')return value;current=current.parentId?map.get(current.parentId):undefined;}return node.document?.[key==='calendar'?'calendarBase':'recordsBase']??false;};return{id:node.id,parentId:node.parentId,kind:node.kind,connections:{calendar:resolve('calendar'),records:resolve('records'),calendarOverride:node.connection?.calendar??null,recordsOverride:node.connection?.records??null}};});
}
export async function applyConnections(tx:Tx,ownerId:string,rootId:string){
 const tree=await connectionTree(tx,ownerId),active=await activeNodeIds(tx,ownerId);const selected=new Set([rootId]);let added=true;while(added){added=false;for(const node of tree)if(node.parentId&&selected.has(node.parentId)&&!selected.has(node.id)){selected.add(node.id);added=true;}}
 for(const node of tree){if(node.kind!=='document'||!selected.has(node.id)||!active.has(node.id))continue;
  const current=await tx.document.findUniqueOrThrow({where:{nodeId:node.id}});const content=structuredClone(current.content) as unknown as EditorNode;
  await tx.document.update({where:{nodeId:node.id},data:{calendarDefault:node.connections.calendar,recordsDefault:node.connections.records}});
  await syncReferences(tx,ownerId,node.id,content);
  await tx.recordGroup.updateMany({where:{documentId:node.id},data:{calendarEnabled:node.connections.calendar,recordsEnabled:node.connections.records}});
  const changed=JSON.stringify(content)!==JSON.stringify(current.content)||current.calendarDefault!==node.connections.calendar||current.recordsDefault!==node.connections.records;
  if(changed)await tx.document.update({where:{nodeId:node.id},data:{content:json(content),version:{increment:1}}});
 }
}
export const updateConnections=(ownerId:string,id:string,patch:{calendar?:boolean|null;records?:boolean|null})=>transact(ownerId,async tx=>{await ownedNode(tx,ownerId,id);await tx.nodeConnection.upsert({where:{nodeId:id},create:{nodeId:id,...patch},update:patch});await applyConnections(tx,ownerId,id);return(await connectionTree(tx,ownerId)).find(node=>node.id===id)!.connections;});
export const readConnectionTree=(ownerId:string)=>connectionTree(db,ownerId);
