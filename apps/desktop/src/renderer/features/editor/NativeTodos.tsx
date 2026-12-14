import { Extension } from '@tiptap/core';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import { Plugin } from '@tiptap/pm/state';
import { markdownTaskTransaction, backspaceTaskToMarkdown, deleteAcrossEmptyTask } from './markdown-task';
import type { EditorNode } from '../../../../../../packages/contracts/index.js';
export const NativeTaskList=TaskList.extend({addAttributes(){return {...this.parent?.(),convertedTaskIds:{default:null,rendered:false}};}});
export const NativeTaskItem=TaskItem.configure({nested:true});
/** Keep body space between and after frames; top body space is created on navigation. */
export const TodoIdentity=Extension.create({name:'planBoundaries',onCreate(){this.editor.view.dispatch(this.editor.state.tr.setMeta('plan-boundaries',true));},addProseMirrorPlugins(){return[new Plugin({appendTransaction:(transactions,_old,state)=>{
 if(!transactions.some(tr=>tr.docChanged||tr.getMeta('plan-boundaries')))return null;
 const positions=new Set<number>();state.doc.descendants((node,pos,parent,index)=>{
  if(node.type.name!=='recordGroup'||!parent)return;
  if(index>0&&parent.child(index-1).type.name!=='paragraph')positions.add(pos);
  if(index===parent.childCount-1||parent.child(index+1).type.name!=='paragraph')positions.add(pos+node.nodeSize);
  return false;
 });
 if(!positions.size)return null;const tr=state.tr;
 for(const pos of [...positions].sort((a,b)=>b-a))tr.insert(pos,state.schema.nodes.paragraph.create());
 return tr.setMeta('addToHistory',false);
}})];}});
export const MarkdownTaskList=Extension.create({name:'markdownTaskList',addProseMirrorPlugins(){return[new Plugin({appendTransaction:(transactions,_old,state)=>transactions.some(tr=>tr.docChanged)?markdownTaskTransaction(state):null,props:{handleKeyDown:(view,event)=>{if(event.key!=='Backspace'&&event.key!=='Delete')return false;if(!view.state.selection.empty)return deleteAcrossEmptyTask(view);return event.key==='Backspace'?backspaceTaskToMarkdown(view):false;}}})];}});
export function sameTodoBody(a:EditorNode,b:EditorNode):boolean{
 const shape=(node:EditorNode):unknown=>({type:node.type,text:node.text,marks:node.marks,attrs:Object.fromEntries(Object.entries(node.attrs??{}).filter(([key,value])=>!['nodeId'].includes(key)&&value!==null).sort(([a],[b])=>a.localeCompare(b))),content:node.content?.map(shape)});
 return JSON.stringify(shape(a))===JSON.stringify(shape(b));
}
