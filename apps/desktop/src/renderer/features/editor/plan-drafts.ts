import type { EditorNode } from '../../../../../../packages/contracts/index.js';

export function planReferences(root:EditorNode){
 const ids=new Set<string>();const visit=(n:EditorNode)=>{if(n.type==='taskReference')ids.add(String(n.attrs?.taskId));n.content?.forEach(visit);};visit(root);return ids;
}
export function hasPlanDraft(root:EditorNode):boolean{
 return root.type==='taskReference'&&typeof root.attrs?.draftTitle==='string'||!!root.content?.some(hasPlanDraft);
}
/** Empty new inputs stay in the local draft, never become empty business tasks. */
export function preparePlanSave(root:EditorNode,existing:Set<string>){
 const content=structuredClone(root);const titles=new Map<string,string>();let incomplete=false;
 const visit=(n:EditorNode)=>{n.content=n.content?.filter(child=>{
  if(child.type==='taskReference'&&typeof child.attrs?.draftTitle==='string'){
   const id=String(child.attrs.taskId),title=child.attrs.draftTitle;
   if(!title.trim()){if(existing.has(id))incomplete=true;else return false;}
   else titles.set(id,title);
  }
  visit(child);return true;
 });};visit(content);return {content,titles,incomplete};
}
