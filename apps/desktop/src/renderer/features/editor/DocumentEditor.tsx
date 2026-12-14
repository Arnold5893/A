import {PlanHabitNotice} from '../../components/PlanHabitNotice';
import {dailyPlanDescription} from '../../../../../../packages/date/daily-title.js';
import {registerSearchEditor} from './document-search';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type CardPoint } from '../../components/ContextCard';
import { createPortal } from 'react-dom';
import { EditorContent, useEditor, type Editor } from '@tiptap/react';
import { closeHistory } from '@tiptap/pm/history';
import { NodeSelection } from '@tiptap/pm/state';
import StarterKit from '@tiptap/starter-kit';
import { NativeTaskList, NativeTaskItem, TodoIdentity, MarkdownTaskList, sameTodoBody } from './NativeTodos';
import { MarkdownPaste } from './markdown-paste';
import { LiveMarkdownMarks } from './live-marks';
import { PlanHistory, deletePlanTask, handlePlanHistoryKey, insertPlanTask } from './PlanHistory';
import { preparePlanSave, planReferences, hasPlanDraft } from './plan-drafts';
import { PlanNavigation } from './PlanNavigation';
import { EdgeTableView } from './EdgeTableView';
import { TableKit } from '@tiptap/extension-table';
import { useQuery } from '@tanstack/react-query';
import {  Bold, Italic, Undo2, Redo2, Check, CloudOff, MoreHorizontal,  Trash2 } from 'lucide-react';
import type { DocumentDTO, EditorNode, TreeNode, TaskDTO } from '../../../../../../packages/contracts/index.js';
import { api, bridge, flushTaskWrites, cacheTasks, queryClient, invalidate, registerDocumentFlusher, useAction, useApp } from '../../lib/api';
import { IconButton, LoadState, Menu } from '../../components/ui';
import { RecordGroup, TaskReference, Columns, Column, ChildDocument, CalendarNode, RecordsNode, CollectionNode, HabitDefinitionNode, EditorContext } from './extensions';
import { DocumentImage, DocumentImageKeys, insertImageFiles } from './DocumentImage';
import { Callout, Highlight } from './Callout';
import { EditorContextMenu } from './EditorContextMenu';
import '../../editor-menu.css';
import { IMAGE_ACCEPT } from '../../../../../../packages/contracts/images.js';
const uid=()=>crypto.randomUUID();
const baseExtensions=[StarterKit.configure({heading:{levels:[1,2,3,4,5,6]},link:{openOnClick:false,protocols:['http','https','mailto']}}),NativeTaskList,NativeTaskItem,TodoIdentity,MarkdownTaskList,MarkdownPaste,LiveMarkdownMarks,PlanNavigation,PlanHistory,TableKit.configure({table:{resizable:true,View:EdgeTableView}}),RecordGroup,TaskReference,Columns,Column,ChildDocument,CalendarNode,RecordsNode,CollectionNode,HabitDefinitionNode,Callout,Highlight];
export function DocumentEditor({node}:{node:TreeNode}){
 const {notify,navigate,refresh}=useApp();const {run}=useAction();const query=useQuery({queryKey:['document',node.id],queryFn:()=>api<DocumentDTO>('document',{id:node.id})});
 if(!query.data)return<LoadState error={query.error} retry={()=>void query.refetch()}/>;
 return<EditorLoaded key={node.id} node={node} initial={query.data} notify={notify} navigate={navigate} refresh={refresh} run={run}/>;
}
type LoadedProps={node:TreeNode;initial:DocumentDTO;notify:(v:string)=>void;navigate:ReturnType<typeof useApp>['navigate'];refresh:()=>Promise<unknown>;run:ReturnType<typeof useAction>['run']};
function EditorLoaded({node,initial,notify,navigate,refresh,run}:LoadedProps){
 const {openTask}=useApp();
 const extensions=useMemo(()=>[...baseExtensions,DocumentImageKeys,DocumentImage.configure({onError:notify})],[notify]);
 const imageInput=useRef<HTMLInputElement>(null);const imagePosition=useRef<number|null>(null);
 const chooseImages=(position:number)=>{imagePosition.current=position;imageInput.current?.click();};
 const unavailableTaskIds=useMemo(()=>{const live=new Set((queryClient.getQueryData<DocumentDTO>(['document',node.id])??initial).tasks.map(task=>task.id));const absent:string[]=[];const scan=(node:EditorNode)=>{if((node.type==='taskReference'||node.type==='taskItem')&&typeof node.attrs?.taskId==='string'&&!live.has(node.attrs.taskId))absent.push(node.attrs.taskId);node.content?.forEach(scan);};scan(initial.content);return absent;},[initial.content,initial.tasks]);const contextTaskId=useRef<string|null>(null);
 const [actionsTarget,setActionsTarget]=useState<HTMLElement|null>(null);useEffect(()=>{setActionsTarget(document.getElementById('document-actions-slot'));});
 const [formatVisible,setFormatVisible]=useState(false);
 const [doc,setDoc]=useState(initial);const [settingsPending,setSettingsPending]=useState(false);const [saveStatus,setSaveStatus]=useState<'saved'|'saving'|'failed'|'dirty'>('saved');const [contextPoint,setContextPoint]=useState<CardPoint|null>(null);const contextPosition=useRef<number|null>(null);const [draftFound,setDraftFound]=useState<{content:EditorNode;version:number}|null>(null);
 const version=useRef(initial.version);const dirty=useRef(false);const paused=useRef(false);const pending=useRef<Promise<void>|null>(null);const timer=useRef<ReturnType<typeof setTimeout>|null>(null);const mounted=useRef(true);const editorRef=useRef<Editor|null>(null);const lastDoc=useRef(initial);const composing=useRef(new Set<string>());const created=useRef(new Set<string>());
 const save=useCallback(async()=>{
  if(pending.current)await pending.current;if(!dirty.current||!editorRef.current||editorRef.current.isDestroyed||paused.current)return;if(editorRef.current.view.composing||composing.current.size){if(timer.current)clearTimeout(timer.current);timer.current=setTimeout(()=>void save(),150);return;}
  const previous=planReferences(lastDoc.current.content);
  const {content,titles,incomplete}=preparePlanSave(editorRef.current.getJSON() as EditorNode,previous);
  if(incomplete)return;
  const current=planReferences(content);
  const deletedTaskIds=[...new Set([...(content.attrs?.planDeletedTaskIds??[]) as string[],...created.current])].filter(id=>previous.has(id)&&!current.has(id));
  dirty.current=false;setSaveStatus('saving');
  const operation=(async()=>{try{const result=await api<DocumentDTO>('saveDocument',{id:node.id,content,deletedTaskIds,schemaVersion:1,expectedVersion:version.current,clientMutationId:uid()});version.current=Math.max(version.current,result.version);cacheTasks(result.tasks??[]);if(editorRef.current){const tr=editorRef.current.state.tr;editorRef.current.state.doc.descendants((n,pos)=>{if(n.type.name==='taskReference'&&typeof n.attrs.draftTitle==='string'&&titles.has(String(n.attrs.taskId))){const saved=result.tasks.find(t=>t.id===n.attrs.taskId);if(saved)tr.setNodeMarkup(pos,undefined,{...n.attrs,draftTitle:n.attrs.draftTitle===titles.get(String(n.attrs.taskId))?null:n.attrs.draftTitle,draftVersion:n.attrs.draftTitle===titles.get(String(n.attrs.taskId))?null:saved.version});}});if(tr.docChanged)editorRef.current.view.dispatch(tr.setMeta('addToHistory',false).setMeta('preventUpdate',true));}lastDoc.current=result;invalidate();if(mounted.current){setDoc(d=>({...d,version:result.version,groups:result.groups,tasks:result.tasks}));setSaveStatus(dirty.current?'dirty':'saved');}if(!dirty.current&&!hasPlanDraft(editorRef.current!.getJSON() as EditorNode))await bridge().draft.clear(node.id);else await bridge().draft.write(node.id,{content:editorRef.current!.getJSON()as EditorNode,version:version.current});}catch(error){dirty.current=true;paused.current=true;if(mounted.current){setSaveStatus('failed');notify((error as Error).message);}}})();pending.current=operation;await operation;pending.current=null;
 },[node.id,notify]);
 const editor=useEditor({extensions,content:initial.content,editorProps:{attributes:{class:'prose-editor','aria-label':'文档正文'},handleDOMEvents:{keydown:(view,event)=>event.key==='Enter'&&(event.isComposing||event.keyCode===229||view.composing)}},onUpdate:({editor})=>{const previous=planReferences(lastDoc.current.content);editor.state.doc.descendants(n=>{if(n.type.name==='taskReference'&&typeof n.attrs.draftTitle==='string'&&!previous.has(String(n.attrs.taskId)))created.current.add(String(n.attrs.taskId));});dirty.current=true;setSaveStatus('dirty');if(timer.current)clearTimeout(timer.current);void bridge().draft.write(node.id,{content:editor.getJSON()as EditorNode,version:version.current}).catch(e=>notify(e.message));timer.current=setTimeout(()=>void save(),700);}},[extensions]);
 editorRef.current=editor;
 useEffect(()=>editor?registerSearchEditor(editor):undefined,[editor]);

 useEffect(()=>{if(!editor)return;const update=(event:Event)=>{const target=event.target;if(!(target instanceof Element))return;if(target.closest('[data-format-document="'+node.id+'"]'))return;setFormatVisible(!editor.isDestroyed&&editor.view.dom.contains(target)&&!target.closest('input,textarea,select,[contenteditable="false"]'));};document.addEventListener('pointerdown',update,true);document.addEventListener('focusin',update,true);return()=>{document.removeEventListener('pointerdown',update,true);document.removeEventListener('focusin',update,true);};},[editor,node.id]);
 useEffect(()=>registerDocumentFlusher(node.id,async()=>{await save();if(dirty.current)throw new Error('请先保存或处理文档草稿后再继续操作');}),[node.id,save]);
 useEffect(()=>{if(initial.version<version.current)return;cacheTasks(initial.tasks);const live=new Set(initial.tasks.map(t=>t.id));const check=(n:EditorNode)=>{if((n.type==='taskReference'||n.type==='taskItem')&&n.attrs?.taskId&&!live.has(String(n.attrs.taskId)))queryClient.setQueryData(['task',String(n.attrs.taskId)],null);n.content?.forEach(check);};check(initial.content);const previous=lastDoc.current;lastDoc.current=initial;if(initial.version!==version.current){const metadata=sameTodoBody(previous.content,initial.content);if(!pending.current&&(metadata||!dirty.current)){version.current=initial.version;setDoc(initial);if(!metadata)editor?.commands.setContent(initial.content,{emitUpdate:false});}}},[initial,editor]);
 useEffect(()=>{mounted.current=true;void bridge().draft.read(node.id).then(d=>{if(d&&JSON.stringify(d.content)!==JSON.stringify(initial.content))setDraftFound(d);});const key=(e:KeyboardEvent)=>{if(editorRef.current&&handlePlanHistoryKey(editorRef.current,e)){void save();return;}if((e.ctrlKey||e.metaKey)&&e.key==='s'){e.preventDefault();paused.current=false;void save();}};window.addEventListener('keydown',key,true);return()=>{mounted.current=false;if(timer.current)clearTimeout(timer.current);void save();window.removeEventListener('keydown',key,true);};},[node.id,save]);
 const reload=async()=>{const result=await api<DocumentDTO>('document',{id:node.id});cacheTasks(result.tasks);version.current=result.version;lastDoc.current=result;setDoc(result);editor?.commands.setContent(result.content,{emitUpdate:false});};
 const settings=async(patch:Record<string,unknown>)=>{setSettingsPending(true);try{await save();if(dirty.current)throw new Error('请先处理保存失败');const result=await api<{habitChanges:{added:number;removed:number;issues?:unknown[]}}>('documentSettings',{id:node.id,...patch});await reload();invalidate();if(patch.includeHabits===true)notify(result.habitChanges.added?`已显示 ${result.habitChanges.added} 项习惯`:result.habitChanges.issues?.length?'存在习惯连接提示，请查看页面说明':'已开启显示习惯，该日期暂无可显示的习惯');else if(patch.includeHabits===false)notify(result.habitChanges.removed?`已隐藏当前计划的 ${result.habitChanges.removed} 项习惯，原记录已保留`:'已关闭当前计划的习惯显示');}finally{setSettingsPending(false);}};
 const mergeReference=async(groupId:string,taskId:string,nodeId:string)=>{
  const result=await api<DocumentDTO>('document',{id:node.id});version.current=Math.max(version.current,result.version);lastDoc.current=result;cacheTasks(result.tasks);setDoc(d=>({...d,groups:result.groups,version:version.current}));
  if(!editor)return;
  let insertion:number|undefined;let already=false;
  editor.state.doc.descendants((n,pos)=>{if(n.type.name==='recordGroup'&&n.attrs.groupId===groupId){insertion=pos+n.nodeSize-1;n.descendants(child=>{if(child.type.name==='taskReference'&&child.attrs.taskId===taskId)already=true;});return false;}});
  if(insertion!==undefined&&!already)editor.commands.insertContentAt(insertion,{type:'taskReference',attrs:{nodeId,taskId}});
 };

 const addBlock=async(kind:string)=>{if(!editor)return;if(kind!=='convertPlan')editor.chain().focus().setTextSelection(contextPosition.current??editor.state.selection.from).run();
  if(kind==='image'){chooseImages(editor.state.selection.from);setContextPoint(null);return;}
  if(kind==='callout'){editor.commands.insertContent({type:'callout',content:[{type:'paragraph'}]});setContextPoint(null);return;}
  if(kind==='child'){const child=await api<TreeNode>('createNode',{kind:'document',parentId:node.id,title:'子文档'});editor.commands.insertContent({type:'childDocument',attrs:{nodeId:uid(),documentId:child.id}});await refresh();}
  else if(kind==='recordGroup'||kind==='convertPlan'){
   if(!doc.planDate)return;
   if(kind==='convertPlan'){
    const {from,to}=editor.state.selection;const text=editor.state.doc.textBetween(from,to,'\n');
    const titles=text.split('\n').filter(value=>value.trim());if(!titles.length)return;
    await save();if(dirty.current)throw new Error('请先保存文档');
    const groupId=uid();const replacement={type:'recordGroup',attrs:{nodeId:uid(),groupId,presentation:'todo'},content:titles.map(title=>({type:'taskReference',attrs:{nodeId:uid(),taskId:uid(),draftTitle:title}}))};
    editor.commands.insertContentAt({from,to},replacement);await save();
   }else editor.commands.insertContent({type:'recordGroup',attrs:{nodeId:uid(),groupId:uid(),presentation:'todo'}});
  }
  else if(kind==='columns2'||kind==='columns3'){const count=kind==='columns2'?2:3;editor.commands.insertContent({type:'columns',attrs:{nodeId:uid()},content:Array.from({length:count},()=>({type:'column',attrs:{nodeId:uid(),width:12/count},content:[{type:'paragraph'}]}))});}
  else if(kind==='table')editor.chain().focus().insertTable({rows:3,cols:3,withHeaderRow:true}).run();
  else if(kind==='bulletList')editor.chain().focus().toggleBulletList().run();else if(kind==='orderedList')editor.chain().focus().toggleOrderedList().run();else if(kind==='taskList')editor.chain().focus().toggleTaskList().run();
  else if(kind==='codeBlock')editor.chain().focus().toggleCodeBlock().run();else if(kind==='blockquote')editor.chain().focus().toggleBlockquote().run();else if(kind==='horizontalRule')editor.chain().focus().setHorizontalRule().run();
  else if(kind.startsWith('heading'))editor.commands.insertContent({type:'heading',attrs:{level:Number(kind.at(-1))}});
  else if(['calendarView','recordView','documentCollection'].includes(kind))editor.commands.insertContent({type:kind,attrs:{nodeId:uid(),viewKey:uid(),parentId:node.parentId}});
  else editor.commands.insertContent({type:'paragraph'});setContextPoint(null);
 };
 const selectedBlock=()=>{if(!editor)return null;const selected=editor.state.selection;const hit=contextPosition.current??selected.from;const position=Math.min(selected instanceof NodeSelection&&hit>=selected.from&&hit<=selected.to?selected.from:hit,editor.state.doc.content.size);const resolved=editor.state.doc.resolve(position);let depth=resolved.depth;for(let d=resolved.depth;d>0;d--){if(['table','recordGroup','taskItem','taskList','calendarView','recordView','documentCollection','codeBlock','columns','callout'].includes(resolved.node(d).type.name)){depth=d;break;}}if(!depth){const block=editor.state.doc.nodeAt(position);return block?{pos:position,block}:null;}const pos=resolved.before(depth);const block=resolved.node(depth);if(block.type.name==='paragraph'&&block.content.size===0){const previous=editor.state.doc.resolve(pos).nodeBefore;if(previous?.type.name==='recordGroup'&&previous.childCount===0&&previous.attrs.presentation!=='table')return{pos:pos-previous.nodeSize,block:previous};}return {pos,block};};
 const deleteBlock=()=>{if(!editor)return;const found=selectedBlock();if(!found)return;const {pos,block}=found;if(block.type.name==='recordGroup'&&!window.confirm(`删除计划框将移除 ${block.childCount} 条事项引用，可通过撤销恢复。`))return;editor.view.dispatch(closeHistory(editor.state.tr));editor.commands.deleteRange({from:pos,to:pos+block.nodeSize});editor.view.dispatch(closeHistory(editor.state.tr));setContextPoint(null);void save();};
 if(!editor)return<LoadState/>;
 return<EditorContext.Provider value={{save,setComposing:(id,value)=>{if(value)composing.current.add(id);else composing.current.delete(id);},newTask:(groupId,afterTaskId,title,replace)=>{const id=insertPlanTask(editor,groupId,afterTaskId,title,replace);if(id)created.current.add(id);},deleteTask:async taskId=>{await flushTaskWrites(taskId);if(deletePlanTask(editor,taskId)){await save();if(dirty.current)throw new Error('事项删除未保存，请重试');}},unavailableTaskIds,setDefaultGroup:async groupId=>settings({defaultGroupId:groupId}),referenceTask:async(groupId,taskId)=>{await save();if(dirty.current)throw new Error('请先保存文档');await api('referenceTask',{id:node.id,groupId,taskId,expectedDocumentVersion:version.current});await mergeReference(groupId,taskId,uid());invalidate();},documentId:node.id}}>{actionsTarget&&createPortal(<div className="document-top-actions"><span className={`save-state ${saveStatus==='failed'?'error':''}`}>{saveStatus==='saved'?<Check size={14}/>:saveStatus==='failed'?<CloudOff size={15}/>:<span className="saving-dot"/>}{saveStatus==='saved'?'已保存':saveStatus==='saving'?'保存中':saveStatus==='failed'?<button onClick={()=>{paused.current=false;void save();}}>保存失败 · 重试</button>:'待保存'}</span>

 <Menu trigger={<IconButton label="文档菜单"><MoreHorizontal size={20}/></IconButton>}>{doc.planDate&&<button type="button" className={`menu-item document-toggle ${doc.includeHabits?'selected':''}`} aria-pressed={doc.includeHabits} disabled={settingsPending} onClick={()=>void run(()=>settings({includeHabits:!doc.includeHabits}))}>显示习惯</button>}<button className="menu-item" onClick={()=>void run(()=>bridge().exportFile('md',node.id))}>导出 Markdown</button><div className="separator"/><button className="menu-item danger" onClick={()=>void run(async()=>{await api('deleteNode',{id:node.id});await refresh();navigate({kind:'today'});})}><Trash2 size={15}/>移入回收站</button></Menu></div>,actionsTarget)}
 <input ref={imageInput} type="file" accept={IMAGE_ACCEPT} multiple hidden aria-label="选择图片" onChange={e=>{const files=Array.from(e.target.files??[]);e.target.value='';void run(()=>insertImageFiles(editor,files,imagePosition.current??editor.state.selection.from));}}/>
 <article className="document-page">{doc.planDate?<div className="daily-plan-title"><span className="daily-plan-date" aria-label="计划日期">{doc.planDate}</span><input className="page-title" aria-label="文档标题" readOnly tabIndex={-1} value={dailyPlanDescription(node.title,doc.planDate)} placeholder=""/></div>:<div className="document-title"><input className="page-title" aria-label="文档标题" key={node.title} defaultValue={node.title} placeholder="未命名" onKeyDown={e=>{if(e.key!=='Enter'||e.nativeEvent.isComposing||e.nativeEvent.keyCode===229||e.ctrlKey||e.metaKey||e.altKey||e.shiftKey)return;const input=e.currentTarget;if(input.selectionStart!==input.value.length||input.selectionEnd!==input.value.length)return;e.preventDefault();editor.commands.focus('start');}} onBlur={e=>{const raw=e.target.value;if(!raw.trim()){e.target.value=node.title;return;}if(raw!==node.title)void run(async()=>{await api('updateNode',{id:node.id,title:raw});await refresh();});}}/></div>}
 <PlanHabitNotice issues={initial.habitIssues??doc.habitIssues??[]} repair={async taskId=>{await save();if(dirty.current)throw new Error('请先处理文档保存失败');await api('repairHabit',{id:node.id,taskId,confirm:true});await reload();invalidate();await refresh();}}/>
 {draftFound&&<div className="draft-banner"><span>发现本机未保存的草稿{draftFound.version!==version.current?'，服务器已有新版本':''}</span><button onClick={()=>{editor.commands.setContent(draftFound.content,{emitUpdate:true});setDraftFound(null);paused.current=false;}}>恢复草稿</button><button onClick={()=>{void bridge().draft.clear(node.id);setDraftFound(null);}}>放弃草稿</button></div>}
 {saveStatus==='failed'&&<div className="draft-banner error">当前内容已保留为本机草稿。<button onClick={()=>void run(async()=>{await reload();dirty.current=false;paused.current=false;setSaveStatus('saved');notify('已载入服务器版本，本机草稿仍保留');})}>载入服务器版本</button></div>}
 <div className="editor-shell" onContextMenu={e=>{if(e.defaultPrevented)return;e.preventDefault();contextTaskId.current=(e.target as Element).closest<HTMLElement>('li[data-type="taskItem"][data-task-id]')?.dataset.taskId??null;const hit=editor.view.posAtCoords({left:e.clientX,top:e.clientY});contextPosition.current=hit?.pos??editor.state.doc.content.size;if(hit&&(hit.pos<editor.state.selection.from||hit.pos>editor.state.selection.to))editor.commands.setTextSelection(hit.pos);setContextPoint({x:e.clientX,y:e.clientY});}} onClick={e=>{if(e.target===e.currentTarget)editor.commands.focus('end');}}><EditorContent editor={editor}/></div></article>
 {formatVisible&&!editor.isDestroyed&&<div className="format-toolbar" data-format-document={node.id} onMouseDown={e=>e.preventDefault()}><IconButton label="粗体" active={editor.isActive('bold')} onClick={()=>editor.chain().focus().toggleBold().run()}><Bold size={16}/></IconButton><IconButton label="斜体" active={editor.isActive('italic')} onClick={()=>editor.chain().focus().toggleItalic().run()}><Italic size={16}/></IconButton><i/><IconButton label="撤销" onClick={()=>editor.chain().focus().undo().run()}><Undo2 size={16}/></IconButton><IconButton label="重做" onClick={()=>editor.chain().focus().redo().run()}><Redo2 size={16}/></IconButton></div>}
 <EditorContextMenu editor={editor} point={contextPoint} onClose={()=>setContextPoint(null)} onInsert={kind=>void run(()=>addBlock(kind))} onDelete={deleteBlock} blockName={({image:'图片',taskItem:'待办事项',taskList:'待办列表',table:'表格',calendarView:'日历',recordView:'总记录视图',documentCollection:'文档集合',columns:'分栏',recordGroup:'计划框',codeBlock:'代码块',horizontalRule:'分割线',callout:'标注'} as Record<string,string>)[selectedBlock()?.block.type.name??'']??'内容'} isPlan={!!doc.planDate} onError={notify} onTaskDetails={contextTaskId.current?()=>{const id=contextTaskId.current;if(id)void run(async()=>{const task=queryClient.getQueryData<TaskDTO>(['task',id])??await api<TaskDTO>('task',{id});openTask(task,false);});}:undefined}/>

 </EditorContext.Provider>;
}
