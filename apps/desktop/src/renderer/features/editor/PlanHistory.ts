import { Extension, type Editor } from '@tiptap/core';
import { closeHistory, undoDepth, redoDepth } from '@tiptap/pm/history';

/** Intent lives in the same undo transaction as the removed reference, not in a toast stack. */
export const PlanHistory=Extension.create({
 name:'planHistory',
 addGlobalAttributes(){return[{types:['doc'],attributes:{planDeletedTaskIds:{default:[],rendered:false}}}];},
});
export function deletePlanTask(editor:Editor,id:string){
 let found:{pos:number;size:number}|undefined;
 editor.state.doc.descendants((node,pos)=>{if(node.type.name==='taskReference'&&node.attrs.taskId===id){found={pos,size:node.nodeSize};return false;}});
 if(!found)return false;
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
 const target=event.target;
 if(target instanceof HTMLInputElement||target instanceof HTMLTextAreaElement){
  if(!target.closest('.record-group')||target.type!=='checkbox'&&target.value!=='')return false;
 }else if(target instanceof Element&&target!==document.body&&!editor.view.dom.contains(target))return false;
 if((redo?redoDepth:undoDepth)(editor.state)===0)return false;
 event.preventDefault();event.stopImmediatePropagation();
 return redo?editor.commands.redo():editor.commands.undo();
}
