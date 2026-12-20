import { randomUUID } from 'node:crypto';
import { transact } from '../db/index.js';
import { activeNodeIds, json, walk } from './common.js';
import { createNodeIn } from './documents.js';
import { initialize } from './daily.js';
import type { EditorNode } from '../../../../packages/contracts/index.js';
import { withoutMarkdownSource } from '../../../../packages/editor/project.js';
export async function ensureHabitMaintenance(ownerId:string){
 await initialize(ownerId);
 return transact(ownerId,async tx=>{
  const preference=await tx.viewPreference.findUnique({where:{ownerId_contextKey:{ownerId,contextKey:'habit-maintenance'}}});
  const id=(preference?.settings as {documentId?:string}|undefined)?.documentId;
  const active=await activeNodeIds(tx,ownerId);
  let node=id&&active.has(id)?await tx.node.findFirst({where:{id,ownerId,kind:'document'}}):null;
  if(!node){
   const folder=await tx.node.findFirst({where:{ownerId,kind:'folder',title:'文档',deletedAt:null}});
   node=await createNodeIn(tx,ownerId,{kind:'document',title:'习惯维护',parentId:folder?.id});
   await tx.viewPreference.upsert({where:{ownerId_contextKey:{ownerId,contextKey:'habit-maintenance'}},create:{ownerId,contextKey:'habit-maintenance',settings:{documentId:node.id}},update:{settings:{documentId:node.id}}});
  }
  const document=await tx.document.findUniqueOrThrow({where:{nodeId:node.id}});
  const content=structuredClone(document.content) as unknown as EditorNode;
  const existing=new Set<string>();walk(content,n=>{if(n.type==='habitDefinitionReference')existing.add(String(n.attrs?.habitId));});
  const habits=await tx.habitDefinition.findMany({where:{ownerId,deletedAt:null},orderBy:{createdAt:'asc'}});
  const missing=habits.filter(h=>!existing.has(h.id));
  if(missing.length){content.content??=[];content.content.push(...missing.map(h=>({type:'habitDefinitionReference',attrs:{nodeId:randomUUID(),habitId:h.id}})),{type:'paragraph'});await tx.document.update({where:{nodeId:node.id},data:{content:json(withoutMarkdownSource(content)),version:{increment:1}}});}
  return node;
 });
}
