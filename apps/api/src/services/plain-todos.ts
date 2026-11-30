import { randomUUID } from 'node:crypto';
import type { Tx } from '../db/index.js';
import { fail } from './common.js';
import type { EditorNode } from '../../../../packages/contracts/index.js';
const text=(node:EditorNode):string=>node.text??node.content?.map(text).join('')??'';
export async function bindPlainTodos(tx:Tx,ownerId:string,documentId:string,content:EditorNode){
 const doc=await tx.document.findUniqueOrThrow({where:{nodeId:documentId}});
 const linked=doc.calendarDefault||doc.recordsDefault;
 const oldItems=new Map<string,string>(),oldGroups=new Map<string,string>();
 const scan=(node:EditorNode)=>{if(node.type==='taskList'&&node.attrs?.nodeId&&node.attrs.groupId)oldGroups.set(String(node.attrs.nodeId),String(node.attrs.groupId));if(node.type==='taskItem'&&node.attrs?.nodeId&&node.attrs.taskId)oldItems.set(String(node.attrs.nodeId),String(node.attrs.taskId));node.content?.forEach(scan);};scan(doc.content as unknown as EditorNode);
 const date=(await tx.dailyPlanIndex.findFirst({where:{ownerId,documentId}}))?.recordDate??null;
 const ids=new Set<string>(),tasks=new Set<string>();
 const visit=async(node:EditorNode,group=false):Promise<void>=>{
  if(node.type==='taskList'||node.type==='taskItem'){
   let id=typeof node.attrs?.nodeId==='string'?node.attrs.nodeId:randomUUID();const copied=ids.has(id);if(copied)id=randomUUID();ids.add(id);node.attrs={...node.attrs,nodeId:id};
   if(copied){delete node.attrs.taskId;delete node.attrs.groupId;}
   if(node.type==='taskList'){
    const groupId=node.attrs.groupId??oldGroups.get(id);if(linked||groupId){node.attrs.groupId=groupId??randomUUID();group=true;}else group=false;
   }else if(group){
    let taskId=(node.attrs.taskId??oldItems.get(id)) as string|undefined;if(taskId&&tasks.has(taskId))taskId=undefined;
    const title=text(node.content?.find(child=>child.type==='paragraph')??{type:'paragraph'}),completed=node.attrs.checked===true;
    if(taskId){const current=await tx.task.findFirst({where:{id:taskId,ownerId}});if(!current)fail('BAD_REFERENCE','待办引用无权限');if(!current.deletedAt&&(current.title!==title||current.completed!==completed))await tx.task.update({where:{id:taskId},data:{title,completed,version:{increment:1}}});}
    else if(linked&&title.trim()){taskId=(await tx.task.create({data:{ownerId,title,completed,recordDate:date}})).id;}
    if(taskId){node.attrs.taskId=taskId;tasks.add(taskId);}
   }
  }
  for(const child of node.content??[])await visit(child,group);
 };await visit(content);
}
