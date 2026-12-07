import { Extension, type Editor } from '@tiptap/core';
import { closeHistory, undoDepth, redoDepth } from '@tiptap/pm/history';

/** Intent lives in the same undo transaction as the removed reference, not in a toast stack. */
export const PlanHistory=Extension.create({
 name:'planHistory',
 addGlobalAttributes(){return[{types:['doc'],attributes:{planDeletedTaskIds:{default:[],rendered:false}}}];},
});
export function insertPlanTask(editor:Editor,groupId:string,afterTaskId?:string,title='',replace=false){
 const id=crypto.randomUUID();let position:number|undefined;let size=0;
 editor.state.doc.descendants((node,pos)=>{
  if(node.type.name==='recordGroup'&&node.attrs.groupId===groupId){position=pos+node.nodeSize-1;node.forEach((child,offset)=>{if(child.attrs.taskId===afterTaskId){position=pos+1+offset+(replace?0:child.nodeSize);size=replace?child.nodeSize:0;}});return false;}
 });
 if(position===undefined)return;
 if(replace){const old=editor.state.doc.nodeAt(position);if(old)editor.view.dispatch(editor.state.tr.setNodeMarkup(position,undefined,{...old.attrs,draftTitle:null,draftVersion:null}).setMeta('addToHistory',false));}
 const reference=editor.schema.nodes.taskReference.create({nodeId:crypto.randomUUID(),taskId:id,draftTitle:title});
 const tr=closeHistory(editor.state.tr).replaceWith(position,position+size,reference);
 if(replace&&afterTaskId)tr.setDocAttribute('planDeletedTaskIds',[...new Set([...(editor.state.doc.attrs.planDeletedTaskIds??[]),afterTaskId])]);
 editor.view.dispatch(tr);editor.view.dispatch(closeHistory(editor.state.tr));
 if(!replace)requestAnimationFrame(()=>{editor.view.dom.querySelector<HTMLTextAreaElement>(`[data-task-id="${id}"] textarea`)?.focus();});
 else editor.commands.focus(undefined,{scrollIntoView:false});
 return id;
}
export function deletePlanTask(editor:Editor,id:string){
 let found:{pos:number;size:number}|undefined;
 editor.state.doc.descendants((node,pos)=>{if(node.type.name==='taskReference'&&node.attrs.taskId===id){found={pos,size:node.nodeSize};return false;}});
 if(!found)return false;
 const reference=editor.state.doc.nodeAt(found.pos)!;if(typeof reference.attrs.draftTitle==='string')editor.view.dispatch(editor.state.tr.setNodeMarkup(found.pos,undefined,{...reference.attrs,draftTitle:null,draftVersion:null}).setMeta('addToHistory',false));
 const deleted=new Set<string>(editor.state.doc.attrs.planDeletedTaskIds??[]);deleted.add(id);
 const tr=closeHistory(editor.state.tr).delete(found.pos,found.pos+found.size).setDocAttribute('planDeletedTaskIds',[...deleted]);
 const active=document.activeElement;const frame=active instanceof Element?active.closest('.record-group'):null;
 editor.view.dispatch(tr);editor.view.dispatch(closeHistory(editor.state.tr));
 frame?.querySelector<HTMLTextAreaElement>('.plan-draft textarea')?.focus();return true;
}
export function handlePlanHistoryKey(editor:Editor,event:KeyboardEvent){
 if(!(event.ctrlKey||event.metaKey)||event.altKey||event.isComposing)return false;
 const redo=event.key.toLowerCase()==='y'||event.key.toLowerCase()==='z'&&event.shiftKey;
 const undo=event.key.toLowerCase()==='z'&&!event.shiftKey;if(!redo&&!undo)return false;
 const target=event.target;if(target instanceof Element&&target.closest('.task-notes'))return false;
 if(target instanceof HTMLInputElement||target instanceof HTMLTextAreaElement){
  if(!target.closest('.record-group')||target.type!=='checkbox'&&target.value!=='')return false;
 }else if(target instanceof Element&&target!==document.body&&!editor.view.dom.contains(target))return false;
 if((redo?redoDepth:undoDepth)(editor.state)===0)return false;
 event.preventDefault();event.stopImmediatePropagation();
 return redo?editor.commands.redo():editor.commands.undo();
}
