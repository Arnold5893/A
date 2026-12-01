import { useEffect, useRef } from 'react';
import { Extension } from '@tiptap/core';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import { NodeViewWrapper, NodeViewContent, ReactNodeViewRenderer, type NodeViewProps, type Editor } from '@tiptap/react';
import { Plugin, TextSelection } from '@tiptap/pm/state';
import { useQuery } from '@tanstack/react-query';
import type { EditorNode, TaskDTO } from '../../../../../../packages/contracts/index.js';
import { api, patchTask, queryClient, useApp } from '../../lib/api';

function TodoView({node,editor,getPos,updateAttributes}:NodeViewProps){
 const {notify}=useApp();const taskId=node.attrs.taskId as string|null;
 const query=useQuery<TaskDTO|null>({queryKey:['task',taskId??node.attrs.nodeId],queryFn:()=>api<TaskDTO>('task',{id:taskId}),enabled:!!taskId&&queryClient.getQueryData(['task',taskId])!==null,initialData:taskId?queryClient.getQueryData<TaskDTO>(['task',taskId]):undefined});
 const task=query.data;const paragraph=node.firstChild;const title=paragraph?.type.name==='paragraph'?paragraph.textContent:'';const checked=node.attrs.checked===true;
 const local=useRef(false),remote=useRef(false),wasUnlinked=useRef(!taskId),seen=useRef<string|null>(null),writeGeneration=useRef(0);
 const latest=useRef({title,checked,taskId});latest.current={title,checked,taskId};if(!taskId)wasUnlinked.current=true;
 useEffect(()=>{
  if(!taskId||!task)return;
  const fresh=seen.current!==taskId&&wasUnlinked.current;seen.current=taskId;wasUnlinked.current=false;
  if(fresh||local.current||editor.view.composing)return;
  const pos=getPos();if(typeof pos!=='number')return;const current=editor.state.doc.nodeAt(pos);if(!current)return;
  const first=current.firstChild;let tr=editor.state.tr;
  if((current.attrs.checked===true)!==(task.completed===true))tr=tr.setNodeMarkup(pos,undefined,{...current.attrs,checked:task.completed===true});
  if(first?.type.name==='paragraph'&&first.textContent!==task.title){
   const from=pos+2,to=from+first.content.size,selection=editor.state.selection;
   let onlyText=true;first.forEach(child=>{if(!child.isText)onlyText=false;});
   if(onlyText){const before=[...first.textContent],after=[...task.title];let prefix=0,suffix=0;while(prefix<before.length&&prefix<after.length&&before[prefix]===after[prefix])prefix++;while(suffix<before.length-prefix&&suffix<after.length-prefix&&before[before.length-1-suffix]===after[after.length-1-suffix])suffix++;const left=before.slice(0,prefix).join('').length,right=before.slice(before.length-suffix).join('').length;tr=tr.insertText(task.title.slice(left,task.title.length-right),from+left,to-right);}else tr=tr.insertText(task.title,from,to);
   if(selection.from>=from&&selection.to<=to)tr=tr.setSelection(TextSelection.create(tr.doc,from+Math.min(selection.anchor-from,task.title.length),from+Math.min(selection.head-from,task.title.length)));
  }
  if(tr.docChanged){remote.current=true;editor.view.dispatch(tr);}
 },[taskId,task?.title,task?.completed,task?.version,editor]);
 useEffect(()=>{
  const generation=++writeGeneration.current;
  if(remote.current){remote.current=false;return;}
  if(!taskId||!task||(task.title===title&&(task.completed===true)===checked)){local.current=false;return;}
  local.current=true;let cancelled=false;
  const send=()=>{if(cancelled)return;if(editor.view.composing){timer=setTimeout(send,120);return;}const next=latest.current;const current=queryClient.getQueryData<TaskDTO>(['task',taskId]);if(!current){local.current=false;return;}void patchTask(current,{title:next.title,completed:next.checked}).catch(error=>notify(error.message)).finally(()=>{if(writeGeneration.current===generation)local.current=false;});};
  let timer=setTimeout(send,180);return()=>{cancelled=true;clearTimeout(timer);};
 },[taskId,title,checked,task?.id]);
 const deleted=!!taskId&&(query.data===null||!!query.error&&!task);
 return<NodeViewWrapper as="li" data-type="taskItem" data-task-id={taskId??undefined} data-checked={checked} style={deleted?{display:'none'}:undefined}><label contentEditable={false}><input type="checkbox" aria-label={`完成 ${title}`} checked={checked} onChange={e=>updateAttributes({checked:e.target.checked})}/></label><NodeViewContent as="div"/></NodeViewWrapper>;
}
const identity=()=>({default:null,rendered:false,keepOnSplit:false});
export const NativeTaskList=TaskList.extend({addAttributes(){return{...this.parent?.(),nodeId:identity(),groupId:identity()};}});
export const NativeTaskItem=TaskItem.extend({addAttributes(){return{...this.parent?.(),nodeId:identity(),taskId:identity()};},addNodeView(){return ReactNodeViewRenderer(TodoView);}}).configure({nested:true});
export const TodoIdentity=Extension.create({name:'todoIdentity',onCreate(){this.editor.view.dispatch(this.editor.state.tr.setMeta('todo-identities',true));},addProseMirrorPlugins(){return[new Plugin({appendTransaction:(_transactions,_old,state)=>{const seen=new Set<string>();const tr=state.tr;state.doc.descendants((node,pos)=>{if(!['taskList','taskItem'].includes(node.type.name))return;const id=node.attrs.nodeId as string|null;if(!id||seen.has(id)){const nodeId=crypto.randomUUID();seen.add(nodeId);tr.setNodeMarkup(pos,undefined,{...node.attrs,nodeId,...(id?node.type.name==='taskItem'?{taskId:null}:{groupId:null}:{})});}else seen.add(id);});return tr.docChanged?tr.setMeta('addToHistory',false):null;}})];}});
export function applyTodoBindings(editor:Editor|null,content:EditorNode){
 if(!editor||editor.isDestroyed)return;const bindings=new Map<string,EditorNode['attrs']>();const scan=(node:EditorNode)=>{if(['taskList','taskItem'].includes(node.type)&&node.attrs?.nodeId)bindings.set(String(node.attrs.nodeId),node.attrs);node.content?.forEach(scan);};scan(content);
 const tr=editor.state.tr;editor.state.doc.descendants((node,pos)=>{const bound=bindings.get(node.attrs.nodeId);if(!bound)return;const key=node.type.name==='taskList'?'groupId':node.type.name==='taskItem'?'taskId':null;if(key&&bound[key]&&node.attrs[key]!==bound[key])tr.setNodeMarkup(pos,undefined,{...node.attrs,[key]:bound[key]});});
 if(tr.docChanged)editor.view.dispatch(tr.setMeta('preventUpdate',true).setMeta('addToHistory',false));
}
export function sameTodoBody(a:EditorNode,b:EditorNode):boolean{
 const shape=(node:EditorNode):unknown=>({type:node.type,text:node.text,marks:node.marks,attrs:Object.fromEntries(Object.entries(node.attrs??{}).filter(([key,value])=>!['nodeId','groupId','taskId'].includes(key)&&value!==null).sort(([a],[b])=>a.localeCompare(b))),content:node.content?.map(shape)});
 return JSON.stringify(shape(a))===JSON.stringify(shape(b));
}
