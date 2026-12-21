import type { EditorNode } from '../../../../../../packages/contracts/index.js';

export function planReferences(root:EditorNode){
 const ids=new Set<string>();const visit=(n:EditorNode)=>{if(n.type==='taskReference')ids.add(String(n.attrs?.taskId));n.content?.forEach(visit);};visit(root);return ids;
}
export function hasPlanDraft(root:EditorNode):boolean{
 return root.type==='taskReference'&&typeof root.attrs?.draftTitle==='string'||!!root.content?.some(hasPlanDraft);
}
/**
 * 新输入的空行仍只留在本地草稿里，不创建空事项；
 * 已有事项允许把标题清空，由带版本的草稿把空标题同步到任务库。
 */
export function preparePlanSave(root:EditorNode,existing:Set<string>){
 const content=structuredClone(root);const titles=new Map<string,string>();
 const visit=(n:EditorNode)=>{n.content=n.content?.filter(child=>{
  if(child.type==='taskReference'&&typeof child.attrs?.draftTitle==='string'){
   const id=String(child.attrs.taskId),title=child.attrs.draftTitle;
   if(!title.trim())return existing.has(id);
   titles.set(id,title);
  }
  visit(child);return true;
 });};visit(content);return {content,titles};
}
