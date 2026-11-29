import { randomUUID } from 'node:crypto';
import { transact } from '../db/index.js';
import { fail, json, ownedNode } from './common.js';
import { syncReferences } from './documents.js';
import { ownedTask } from './scope.js';
import type { EditorNode } from '../../../../packages/contracts/index.js';
const nodeText=(n:EditorNode):string=>n.text??n.content?.map(nodeText).join('')??'';
export async function convertGroup(ownerId:string,documentId:string,index:number,expectedVersion:number,mode:'record'|'plain',path?:number[]){
 return transact(ownerId,async tx=>{
  await ownedNode(tx,ownerId,documentId);const doc=await tx.document.findUniqueOrThrow({where:{nodeId:documentId}});if(doc.version!==expectedVersion)fail('VERSION_CONFLICT','文档已更新，请重新载入',409);
  const content=structuredClone(doc.content)as unknown as EditorNode;const indices=path??[index];let container=content;for(const i of indices.slice(0,-1)){const child=container.content?.[i];if(!child)fail('NO_BLOCK','请选择内容块');container=child;}const blockIndex=indices.at(-1)!;const selected=container.content?.[blockIndex];if(!selected)fail('NO_BLOCK','请选择内容块');
  let replacement:EditorNode;
  if(mode==='record'){
   if(!['taskList','bulletList','orderedList'].includes(selected.type))fail('NOT_LIST','请选择普通待办、项目列表或有序列表');
   const tasks=[];for(const item of selected.content??[]){const task=await tx.task.create({data:{ownerId,title:nodeText(item),recordDate:(await tx.dailyPlanIndex.findFirst({where:{ownerId,documentId}}))?.recordDate??null,completed:selected.type==='taskList'?item.attrs?.checked===true:false}});tasks.push({type:'taskReference',attrs:{nodeId:randomUUID(),taskId:task.id}});}
   replacement={type:'recordGroup',attrs:{nodeId:randomUUID(),groupId:randomUUID(),presentation:'todo'},content:tasks};
  }else{
   if(selected.type!=='recordGroup')fail('NOT_GROUP','请选择参与记录的待办组');const items:EditorNode[]=[];
   for(const item of selected.content??[]){const task=await ownedTask(tx,ownerId,String(item.attrs?.taskId));items.push({type:'taskItem',attrs:{checked:task.completed===true},content:[{type:'paragraph',content:task.title?[{type:'text',text:task.title}]:[]}]});}
   replacement={type:'taskList',content:items.length?items:[{type:'taskItem',attrs:{checked:false},content:[{type:'paragraph'}]}]};
  }
  container.content![blockIndex]=replacement;await syncReferences(tx,ownerId,documentId,content);return tx.document.update({where:{nodeId:documentId},data:{content:json(content),version:{increment:1}}});
 });
}
