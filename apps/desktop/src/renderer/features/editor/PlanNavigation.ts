import { Extension, type Editor } from '@tiptap/core';
import { insertPlanTask } from './PlanHistory';
import { NodeSelection } from '@tiptap/pm/state';

const isPlanNode=(name:string)=>name==='recordGroup'||name==='taskReference';
function focusPlan(editor:Editor,direction:1|-1):boolean{
 const {selection,doc}=editor.state;
 let position:number;
 if(selection instanceof NodeSelection&&isPlanNode(selection.node.type.name))position=selection.from;
 else{
  if(!selection.empty||!selection.$from.depth||!selection.$from.parent.isTextblock)return false;
  if(selection.$from.parentOffset!==(direction===1?selection.$from.parent.content.size:0))return false;
  position=direction===1?selection.$from.after():selection.$from.before();
  if(direction===-1){const previous=doc.resolve(position).nodeBefore;if(!previous)return false;position-=previous.nodeSize;}
  if(!isPlanNode(doc.nodeAt(position)?.type.name??''))return false;
 }
 const dom=editor.view.nodeDOM(position);
 if(!(dom instanceof HTMLElement))return false;
 const inputs=dom.querySelectorAll<HTMLTextAreaElement>('textarea.task-title,.plan-draft textarea');
 const input=direction===1?inputs[0]:inputs[inputs.length-1];
 if(!input){const group=doc.nodeAt(position);if(group?.type.name==='recordGroup'&&!group.childCount){insertPlanTask(editor,String(group.attrs.groupId));return true;}return false;}
 input.focus({preventScroll:true});
 const caret=direction===1?0:input.value.length;input.setSelectionRange(caret,caret);
 return true;
}

/** Frame navigation enters an input, never an invisible destructive node selection. */
export const PlanNavigation=Extension.create({
 name:'planNavigation',priority:1100,
 addKeyboardShortcuts(){
  const protect=(direction:1|-1)=>{
   const selection=this.editor.state.selection;
   if(selection instanceof NodeSelection&&isPlanNode(selection.node.type.name)){focusPlan(this.editor,direction);return true;}
   return focusPlan(this.editor,direction);
  };
  return {ArrowDown:()=>focusPlan(this.editor,1),ArrowUp:()=>focusPlan(this.editor,-1),Delete:()=>protect(1),Backspace:()=>protect(-1)};
 },
});
