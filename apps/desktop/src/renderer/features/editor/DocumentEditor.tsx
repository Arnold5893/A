import {PlanHabitNotice} from '../../components/PlanHabitNotice';
import {dailyPlanDescription} from '../../../../../../packages/date/daily-title.js';
import {registerSearchEditor} from './document-search';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type CardPoint } from '../../components/ContextCard';
import { createPortal } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import { useEditor, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { NativeTaskList, NativeTaskItem, TodoIdentity, MarkdownTaskList, sameTodoBody } from './NativeTodos';
import { MarkdownPaste } from './markdown-paste';
import { InlineMarkdownInput } from './markdown-input';
import { LiveMarkdownMarks } from './live-marks';
import { PlanHistory, deletePlanTask, insertPlanTask } from './PlanHistory';
import { preparePlanSave, planReferences, hasPlanDraft } from './plan-drafts';
import { PlanNavigation } from './PlanNavigation';
import { EdgeTableView } from './EdgeTableView';
import { TableKit } from '@tiptap/extension-table';
import { useQuery } from '@tanstack/react-query';
import { Check, CloudOff, MoreHorizontal, Trash2 } from 'lucide-react';
import type { DocumentDTO, EditorNode, TreeNode, TaskDTO } from '../../../../../../packages/contracts/index.js';
import { api, AppContext, bridge, flushTaskWrites, cacheTasks, patchTask, queryClient, invalidate, registerDocumentFlusher, useAction, useApp } from '../../lib/api';
import { IconButton, LoadState, Menu, Modal } from '../../components/ui';
import { RecordGroup, TaskReference, Columns, Column, ChildDocument, CalendarNode, RecordsNode, CollectionNode, HabitDefinitionNode, EditorContext } from './extensions';
import { DocumentImage, DocumentImageKeys } from './DocumentImage';
import { Callout, Highlight } from './Callout';
import { TextEditor, type TextEditorApi } from './TextEditor';
import { TextContextMenu } from './TextContextMenu';
import { PlanGroupWidget } from './PlanGroupWidget';
import { TaskNotes } from './TaskNotes';
import { fromText, toText } from '../../../../../../packages/editor/project.js';
import '../../editor-menu.css';
import { IMAGE_ACCEPT } from '../../../../../../packages/contracts/images.js';
const uid=()=>crypto.randomUUID();
const baseExtensions=[StarterKit.configure({heading:{levels:[1,2,3,4,5,6]},link:{openOnClick:false,protocols:['http','https','mailto']}}),NativeTaskList,NativeTaskItem,TodoIdentity,MarkdownTaskList,MarkdownPaste,LiveMarkdownMarks,PlanNavigation,PlanHistory,TableKit.configure({table:{resizable:true,View:EdgeTableView}}),RecordGroup,TaskReference,Columns,Column,ChildDocument,CalendarNode,RecordsNode,CollectionNode,HabitDefinitionNode,Callout,Highlight,InlineMarkdownInput];
export function DocumentEditor({node}:{node:TreeNode}){
 const {notify,navigate,refresh}=useApp();const {run}=useAction();const query=useQuery({queryKey:['document',node.id],queryFn:()=>api<DocumentDTO>('document',{id:node.id})});
 if(!query.data)return<LoadState error={query.error} retry={()=>void query.refetch()}/>;
 return<EditorLoaded key={node.id} node={node} initial={query.data} notify={notify} navigate={navigate} refresh={refresh} run={run}/>;
}
type LoadedProps={node:TreeNode;initial:DocumentDTO;notify:(v:string)=>void;navigate:ReturnType<typeof useApp>['navigate'];refresh:()=>Promise<unknown>;run:ReturnType<typeof useAction>['run']};
function EditorLoaded({node,initial,notify,navigate,refresh,run}:LoadedProps){
 const app=useApp();const {openTask,nodes,bootstrap}=app;
 const extensions=useMemo(()=>[...baseExtensions,DocumentImageKeys,DocumentImage.configure({onError:notify})],[notify]);
 const imageInput=useRef<HTMLInputElement>(null);const imagePosition=useRef<number|null>(null);
 const chooseImages=(position:number)=>{imagePosition.current=position;imageInput.current?.click();};
 const unavailableTaskIds=useMemo(()=>{const live=new Set((queryClient.getQueryData<DocumentDTO>(['document',node.id])??initial).tasks.map(task=>task.id));const absent:string[]=[];const scan=(node:EditorNode)=>{if((node.type==='taskReference'||node.type==='taskItem')&&typeof node.attrs?.taskId==='string'&&!live.has(node.attrs.taskId))absent.push(node.attrs.taskId);node.content?.forEach(scan);};scan(initial.content);return absent;},[initial.content,initial.tasks]);
 const [actionsTarget,setActionsTarget]=useState<HTMLElement|null>(null);useEffect(()=>{setActionsTarget(document.getElementById('document-actions-slot'));});
 const [propsTask,setPropsTask]=useState<{taskId:string;point:CardPoint|null;anchor:{left:number;top:number;width:number}|null}|null>(null);
 const propsPanel=useRef<HTMLDivElement>(null);
 useEffect(()=>{if(!propsTask)return;const close=(event:PointerEvent)=>{if(!propsPanel.current?.contains(event.target as Node))setPropsTask(null);};const key=(event:KeyboardEvent)=>{if(event.key==='Escape')setPropsTask(null);};window.addEventListener('pointerdown',close,true);window.addEventListener('keydown',key);return()=>{window.removeEventListener('pointerdown',close,true);window.removeEventListener('keydown',key);};},[propsTask]);
 const [referenceGroup,setReferenceGroup]=useState<string|null>(null);const [referenceSearch,setReferenceSearch]=useState('');
 const referenceOptions=useQuery({queryKey:['taskOptions',referenceSearch],queryFn:()=>api<{id:string;title:string;recordDate:string|null}[]>('taskOptions',{q:referenceSearch}),enabled:!!referenceGroup});
 const [doc,setDoc]=useState(initial);const [settingsPending,setSettingsPending]=useState(false);const [saveStatus,setSaveStatus]=useState<'saved'|'saving'|'failed'|'dirty'>('saved');const [contextPoint,setContextPoint]=useState<CardPoint|null>(null);const [tableContext,setTableContext]=useState<{from:number;row:number;col:number;cell:boolean}|null>(null);const [draftFound,setDraftFound]=useState<{content:EditorNode;version:number}|null>(null);
 const version=useRef(initial.version);const dirty=useRef(false);const paused=useRef(false);const pending=useRef<Promise<void>|null>(null);const timer=useRef<ReturnType<typeof setTimeout>|null>(null);const mounted=useRef(true);const editorRef=useRef<Editor|null>(null);const lastDoc=useRef(initial);const composing=useRef(new Set<string>());const created=useRef(new Set<string>());const extraDeleted=useRef(new Set<string>());
 const textApi=useRef<TextEditorApi|null>(null);
 const [initialText]=useState(()=>{
  const titles=new Map(initial.tasks.map(task=>[task.id,task.title]));
  return {current:toText(initial.content,{taskTitle:id=>titles.get(id)})};
 });
 const tasksById=useMemo(()=>new Map(doc.tasks.map(t=>[t.id,t])),[doc.tasks]);
 const taskMap=useRef(tasksById);taskMap.current=tasksById;
 const [taskRev,setTaskRev]=useState(0);
 const taskFor=useCallback((id:string):TaskDTO|undefined=>queryClient.getQueryData<TaskDTO>(['task',id])??taskMap.current.get(id),[/*只读缓存*/]);
 const textFrom=useCallback((content:EditorNode)=>toText(content,{taskTitle:id=>taskFor(id)?.title}),[taskFor]);
 const handleTextChange=useCallback((value:string)=>{const target=editorRef.current;if(!target||target.isDestroyed)return;const previous=target.getJSON() as EditorNode;const next=fromText(value,{previous,taskTitle:id=>taskFor(id)?.title,taskVersion:id=>taskFor(id)?.version});target.commands.setContent(next,{emitUpdate:true});},[taskFor]);
 const save=useCallback(async()=>{
  if(pending.current)await pending.current;if(!dirty.current||!editorRef.current||editorRef.current.isDestroyed||paused.current)return;if(editorRef.current.view.composing||composing.current.size){if(timer.current)clearTimeout(timer.current);timer.current=setTimeout(()=>void save(),150);return;}
  const previous=planReferences(lastDoc.current.content);
  const {content,titles,incomplete}=preparePlanSave(editorRef.current.getJSON() as EditorNode,previous);
  if(incomplete)return;
  // 先给文本里新写的事项行补上 `^t=` 身份，再发请求，避免保存期间继续输入导致身份漂移。
  textApi.current?.anchorTasks([...titles.entries()].map(([taskId,title])=>({taskId,title})));
  const current=planReferences(content);
  const deletedTaskIds=[...new Set([...(content.attrs?.planDeletedTaskIds??[]) as string[],...created.current,...extraDeleted.current])].filter(id=>previous.has(id)&&!current.has(id));
  dirty.current=false;setSaveStatus('saving');
  const operation=(async()=>{try{const result=await api<DocumentDTO>('saveDocument',{id:node.id,content,deletedTaskIds,schemaVersion:1,expectedVersion:version.current,clientMutationId:uid()});version.current=Math.max(version.current,result.version);cacheTasks(result.tasks??[]);if(editorRef.current){const tr=editorRef.current.state.tr;editorRef.current.state.doc.descendants((n,pos)=>{if(n.type.name==='taskReference'&&typeof n.attrs.draftTitle==='string'&&titles.has(String(n.attrs.taskId))){const saved=result.tasks.find(t=>t.id===n.attrs.taskId);if(saved)tr.setNodeMarkup(pos,undefined,{...n.attrs,draftTitle:n.attrs.draftTitle===titles.get(String(n.attrs.taskId))?null:n.attrs.draftTitle,draftVersion:n.attrs.draftTitle===titles.get(String(n.attrs.taskId))?null:saved.version});}});if(tr.docChanged)editorRef.current.view.dispatch(tr.setMeta('addToHistory',false).setMeta('preventUpdate',true));}lastDoc.current=result;extraDeleted.current.clear();invalidate();if(mounted.current){setDoc(d=>({...d,version:result.version,groups:result.groups,tasks:result.tasks}));setTaskRev(v=>v+1);setSaveStatus(dirty.current?'dirty':'saved');}if(!dirty.current&&!hasPlanDraft(editorRef.current!.getJSON() as EditorNode))await bridge().draft.clear(node.id);else await bridge().draft.write(node.id,{content:editorRef.current!.getJSON()as EditorNode,version:version.current});}catch(error){dirty.current=true;paused.current=true;if(mounted.current){setSaveStatus('failed');notify((error as Error).message);}}})();pending.current=operation;await operation;pending.current=null;
 },[node.id,notify]);
 const editor=useEditor({extensions,content:initial.content,editorProps:{attributes:{class:'prose-editor','aria-label':'文档正文'},handleDOMEvents:{keydown:(view,event)=>event.key==='Enter'&&(event.isComposing||event.keyCode===229||view.composing)}},onUpdate:({editor})=>{const previous=planReferences(lastDoc.current.content);editor.state.doc.descendants(n=>{if(n.type.name==='taskReference'&&typeof n.attrs.draftTitle==='string'&&!previous.has(String(n.attrs.taskId)))created.current.add(String(n.attrs.taskId));});dirty.current=true;if(!paused.current)setSaveStatus('dirty');if(timer.current)clearTimeout(timer.current);void bridge().draft.write(node.id,{content:editor.getJSON()as EditorNode,version:version.current}).catch(e=>notify(e.message));timer.current=setTimeout(()=>void save(),700);}},[extensions]);
 editorRef.current=editor;
 useEffect(()=>editor?registerSearchEditor(editor):undefined,[editor]);

 useEffect(()=>registerDocumentFlusher(node.id,async()=>{await save();if(dirty.current)throw new Error('请先保存或处理文档草稿后再继续操作');}),[node.id,save]);
 useEffect(()=>{if(initial.version<version.current)return;cacheTasks(initial.tasks);const live=new Set(initial.tasks.map(t=>t.id));const check=(n:EditorNode)=>{if((n.type==='taskReference'||n.type==='taskItem')&&n.attrs?.taskId&&!live.has(String(n.attrs.taskId)))queryClient.setQueryData(['task',String(n.attrs.taskId)],null);n.content?.forEach(check);};check(initial.content);const previous=lastDoc.current;lastDoc.current=initial;if(initial.version!==version.current){const metadata=sameTodoBody(previous.content,initial.content);if(!pending.current&&(metadata||!dirty.current)){version.current=initial.version;setDoc(initial);if(!metadata){editor?.commands.setContent(initial.content,{emitUpdate:false});textApi.current?.setText(textFrom(initial.content));setTaskRev(v=>v+1);}}}}, [initial,editor,textFrom]);
 useEffect(()=>{mounted.current=true;void bridge().draft.read(node.id).then(d=>{if(d&&JSON.stringify(d.content)!==JSON.stringify(initial.content))setDraftFound(d);});const key=(e:KeyboardEvent)=>{if((e.ctrlKey||e.metaKey)&&e.key==='s'){e.preventDefault();paused.current=false;void save();}};window.addEventListener('keydown',key,true);return()=>{mounted.current=false;if(timer.current)clearTimeout(timer.current);void save();window.removeEventListener('keydown',key,true);};},[node.id,save]);
 const reload=async()=>{const result=await api<DocumentDTO>('document',{id:node.id});cacheTasks(result.tasks);version.current=result.version;lastDoc.current=result;setDoc(result);editor?.commands.setContent(result.content,{emitUpdate:false});textApi.current?.setText(textFrom(result.content));setTaskRev(v=>v+1);};
 const settings=async(patch:Record<string,unknown>)=>{setSettingsPending(true);try{await save();if(dirty.current)throw new Error('请先处理保存失败');const result=await api<{habitChanges:{added:number;removed:number;issues?:unknown[]}}>('documentSettings',{id:node.id,...patch});await reload();invalidate();if(patch.includeHabits===true)notify(result.habitChanges.added?`已显示 ${result.habitChanges.added} 项习惯`:result.habitChanges.issues?.length?'存在习惯连接提示，请查看页面说明':'已开启显示习惯，该日期暂无可显示的习惯');else if(patch.includeHabits===false)notify(result.habitChanges.removed?`已隐藏当前计划的 ${result.habitChanges.removed} 项习惯，原记录已保留`:'已关闭当前计划的习惯显示');}finally{setSettingsPending(false);}};
 if(!editor)return<LoadState/>;
 const propsTaskData=propsTask?(queryClient.getQueryData<TaskDTO>(['task',propsTask.taskId])??taskMap.current.get(propsTask.taskId)):undefined;
 const referenceInto=async(groupId:string,taskId:string)=>{await save();if(dirty.current)throw new Error('请先保存文档');await api('referenceTask',{id:node.id,groupId,taskId,expectedDocumentVersion:version.current});await reload();invalidate();};
 return<EditorContext.Provider value={{save,setComposing:(id,value)=>{if(value)composing.current.add(id);else composing.current.delete(id);},newTask:(groupId,afterTaskId,title,replace)=>{const id=insertPlanTask(editor,groupId,afterTaskId,title,replace);if(id)created.current.add(id);},deleteTask:async taskId=>{await flushTaskWrites(taskId);if(deletePlanTask(editor,taskId)){await save();if(dirty.current)throw new Error('事项删除未保存，请重试');}},unavailableTaskIds,setDefaultGroup:async groupId=>settings({defaultGroupId:groupId}),referenceTask:async(groupId,taskId)=>{await referenceInto(groupId,taskId);},documentId:node.id}}>{actionsTarget&&createPortal(<div className="document-top-actions"><span className={`save-state ${saveStatus==='failed'?'error':''}`}>{saveStatus==='saved'?<Check size={14}/>:saveStatus==='failed'?<CloudOff size={15}/>:<span className="saving-dot"/>}{saveStatus==='saved'?'已保存':saveStatus==='saving'?'保存中':saveStatus==='failed'?<button onClick={()=>{paused.current=false;void save();}}>保存失败 · 重试</button>:'待保存'}</span>

 <Menu trigger={<IconButton label="文档菜单"><MoreHorizontal size={20}/></IconButton>}>{doc.planDate&&<button type="button" className={`menu-item document-toggle ${doc.includeHabits?'selected':''}`} aria-pressed={doc.includeHabits} disabled={settingsPending} onClick={()=>void run(()=>settings({includeHabits:!doc.includeHabits}))}>显示习惯</button>} <button className="menu-item" onClick={()=>void run(()=>bridge().exportFile('md',node.id))}>导出 Markdown</button><div className="separator"/><button className="menu-item danger" onClick={()=>void run(async()=>{await api('deleteNode',{id:node.id});await refresh();navigate({kind:'today'});})}><Trash2 size={15}/>移入回收站</button></Menu></div>,actionsTarget)}
 <input ref={imageInput} type="file" accept={IMAGE_ACCEPT} multiple hidden aria-label="选择图片" onChange={e=>{const files=Array.from(e.target.files??[]);e.target.value='';void run(()=>textApi.current?.insertImages(files,imagePosition.current!==null&&imagePosition.current>=0?imagePosition.current:undefined)??Promise.resolve());}}/>
 <article className="document-page" onContextMenu={e=>{const target=e.target instanceof Element?e.target:null;if(target&&!target.closest('.text-editor-shell')&&target.closest('input,textarea,select,button,.document-title,.daily-plan-title,.draft-banner'))return;if(e.defaultPrevented)return;e.preventDefault();const tableWrap=target?.closest<HTMLElement>('.cm-md-table-widget-wrap');const widget=target?.closest<HTMLElement>('.cm-md-table-widget')??tableWrap?.querySelector<HTMLElement>('.cm-md-table-widget')??null;const cell=target?.closest<HTMLElement>('.cm-md-table-cell');const tableHandle=target?.closest<HTMLElement>('.cm-md-table-handle');if(widget?.dataset.tableFrom!==undefined){setTableContext({from:Number(widget.dataset.tableFrom),row:Number(tableHandle?.dataset.row??cell?.dataset.row??0),col:Number(tableHandle?.dataset.col??cell?.dataset.col??0),cell:!!cell});}else{setTableContext(null);textApi.current?.setCursorAtPoint(e.clientX,e.clientY,e.target instanceof Node?e.target:null);}setContextPoint({x:e.clientX,y:e.clientY});}}>{doc.planDate?<div className="daily-plan-title"><span className="daily-plan-date" aria-label="计划日期">{doc.planDate}</span><input className="page-title" aria-label="文档标题" readOnly tabIndex={-1} value={dailyPlanDescription(node.title,doc.planDate)} placeholder=""/></div>:<div className="document-title"><input className="page-title" aria-label="文档标题" key={node.title} defaultValue={node.title} placeholder="未命名" onKeyDown={e=>{if(e.key!=='Enter'||e.nativeEvent.isComposing||e.nativeEvent.keyCode===229||e.ctrlKey||e.metaKey||e.altKey||e.shiftKey)return;const input=e.currentTarget;if(input.selectionStart!==input.value.length||input.selectionEnd!==input.value.length)return;e.preventDefault();textApi.current?.focus('start');}} onBlur={e=>{const raw=e.target.value;if(!raw.trim()){e.target.value=node.title;return;}if(raw!==node.title)void run(async()=>{await api('updateNode',{id:node.id,title:raw});await refresh();});}}/></div>}
 <PlanHabitNotice issues={initial.habitIssues??doc.habitIssues??[]} repair={async taskId=>{await save();if(dirty.current)throw new Error('请先处理文档保存失败');await api('repairHabit',{id:node.id,taskId,confirm:true});await reload();invalidate();await refresh();}}/>
 {draftFound&&<div className="draft-banner"><span>发现本机未保存的草稿{draftFound.version!==version.current?'，服务器已有新版本':''}</span><button onClick={()=>{editor.commands.setContent(draftFound.content,{emitUpdate:true});textApi.current?.setText(textFrom(draftFound.content));setTaskRev(v=>v+1);setDraftFound(null);paused.current=false;}}>恢复草稿</button><button onClick={()=>{void bridge().draft.clear(node.id);setDraftFound(null);}}>放弃草稿</button></div>}
 {saveStatus==='failed'&&<div className="draft-banner error">当前内容已保留为本机草稿。<button onClick={()=>void run(async()=>{await reload();dirty.current=false;paused.current=false;setSaveStatus('saved');notify('已载入服务器版本，本机草稿仍保留');})}>载入服务器版本</button></div>}
 <div className="editor-shell"><TextEditor documentId={node.id} initial={initialText.current} taskRevision={taskRev} onChange={handleTextChange} onSave={()=>{paused.current=false;void save();}} onReady={api=>{textApi.current=api;}} callbacks={{resolveTask:id=>{const task=taskFor(id);return task?{title:task.title,completed:task.completed===true,version:task.version,habitId:task.habitId,actualSeconds:task.actualSeconds}:undefined;},onToggleTask:(id,completed)=>void run(async()=>{await save();const latest=taskFor(id);if(!latest)return;await patchTask(latest,{completed});setTaskRev(v=>v+1);}),onOpenTask:id=>void run(async()=>{const task=taskFor(id)??await api<TaskDTO>('task',{id});openTask(task,false);}),openLink:url=>{if(/^https?:\/\//i.test(url)||/^mailto:/i.test(url))window.open(url,'_blank');},onError:notify,resolveDocumentTitle:id=>nodes.find(n=>n.id===id)?.title,resolveHabitTitle:id=>bootstrap.habits.find(h=>h.id===id)?.title,markTaskDeleted:id=>extraDeleted.current.add(id),setDefaultGroup:groupId=>settings({defaultGroupId:groupId}),referenceTask:(groupId,taskId)=>referenceInto(groupId,taskId),unavailableTaskIds,mountPlanGroup:(container,props)=>{const root=createRoot(container);root.render(<QueryClientProvider client={queryClient}><AppContext.Provider value={app}><PlanGroupWidget {...props}/></AppContext.Provider></QueryClientProvider>);return()=>{queueMicrotask(()=>{try{root.unmount();}catch{/* 已卸载 */}});};}}}/></div></article>

 <TextContextMenu point={contextPoint} onClose={()=>{setContextPoint(null);setTableContext(null);}} api={textApi.current} isPlan={!!doc.planDate} table={tableContext} onTableAction={action=>{if(!tableContext)return;textApi.current?.tableAction(tableContext.from,action,tableContext.row,tableContext.col);}} onPickImage={()=>chooseImages(-1)} onOpenTask={id=>void run(async()=>{const task=taskFor(id)??await api<TaskDTO>('task',{id});openTask(task,false);})} onError={notify}
  onEditTaskProps={(taskId,point)=>void run(async()=>{
    const line = point ? document.elementsFromPoint(point.x,point.y).map(el=>el.closest('.cm-line')).find(Boolean) : null;
    const rect = line?.getBoundingClientRect();
    const task=await api<TaskDTO>('task',{id:taskId});cacheTasks([task]);setContextPoint(null);
    setPropsTask({taskId,point,anchor:rect?{left:rect.left,top:rect.bottom+4,width:Math.max(320,rect.width)}:null});
  })}
  onSetDefaultGroup={groupId=>void run(()=>settings({defaultGroupId:groupId}))}
  onReferenceTask={groupId=>{setContextPoint(null);setReferenceSearch('');setReferenceGroup(groupId);}}
  onReplaceHabitTask={taskId=>{extraDeleted.current.add(taskId);void save();}}/>
 {propsTask&&propsTaskData&&<div ref={propsPanel} className="plan-props-popover plan-inline-properties" role="dialog" aria-label="本次属性" style={{left:Math.max(12,Math.min(propsTask.anchor?.left??propsTask.point?.x??120,window.innerWidth-(propsTask.anchor?.width??380)-12)),top:Math.max(12,Math.min(propsTask.anchor?.top??propsTask.point?.y??120,window.innerHeight-340)),width:propsTask.anchor?.width??380}} onContextMenu={e=>e.stopPropagation()}>
   <TaskNotes key={propsTaskData.id} label="事项说明" value={propsTaskData.reflection} loading={propsTaskData.reflectionComplete===false} onSave={async reflection=>{const updated=await patchTask(taskFor(propsTaskData.id)??propsTaskData,{reflection:reflection||null});if(updated)cacheTasks([updated]);setTaskRev(v=>v+1);}} onError={error=>notify(error.message)}/>
 </div>}
 <Modal open={!!referenceGroup} onOpenChange={open=>{if(!open)setReferenceGroup(null);}} title="引用已有事项" className="search-modal reference-picker">
   <input aria-label="搜索已有事项" placeholder="搜索事项" value={referenceSearch} onChange={event=>setReferenceSearch(event.target.value)}/>
   <div className="search-results">
     {referenceOptions.data?.map(task=><button type="button" key={task.id} onClick={()=>{const groupId=referenceGroup;setReferenceGroup(null);if(groupId)void run(()=>referenceInto(groupId,task.id));}}><span>{task.title}</span></button>)}
     {!referenceOptions.data?.length&&<p className="picker-empty">{referenceOptions.isLoading?'正在加载…':'没有匹配的事项'}</p>}
   </div>
 </Modal>

 </EditorContext.Provider>;
}
