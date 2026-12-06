import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { Node, mergeAttributes } from '@tiptap/core';
import { NodeViewWrapper, NodeViewContent, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react';
import { useQuery } from '@tanstack/react-query';
import { FileText } from 'lucide-react';
import type { TaskDTO } from '../../../../../../packages/contracts/index.js';
import { api, patchTask, useApp, useAction, queryClient } from '../../lib/api';
import { Modal, Menu } from '../../components/ui';
import { CalendarView } from '../views/CalendarView';
import { GroupTaskTable } from './GroupTaskTable';
import { closeHistory } from '@tiptap/pm/history';
import { Records } from '../views/Records';
import { ContextCard, type CardPoint } from '../../components/ContextCard';
import { formatInTimeZone } from 'date-fns-tz';
import { timestamp } from '../../../../../../packages/date/index.js';
import { LiveTextarea } from '../../components/LiveTextarea';
import { movePlanCaret } from './plan-caret';
import { planInputAction } from './plan-input';
import { LiveInput } from '../../components/LiveInput';
export const EditorContext=createContext<{
 deleteTask:(taskId:string)=>Promise<void>;
 save:()=>Promise<void>;setComposing:(id:string,value:boolean)=>void;newTask:(groupId:string,afterTaskId?:string,title?:string,replace?:boolean)=>void;
 unavailableTaskIds:string[];
 referenceTask:(groupId:string,taskId:string)=>Promise<void>;documentId:string;
 setDefaultGroup:(groupId:string)=>Promise<void>;
 groups:{id:string;calendarEnabled:boolean;recordsEnabled:boolean}[];
 setConnections:(groupId:string,calendar:boolean,records:boolean)=>Promise<void>;
}>({save:async()=>{},setComposing:()=>{},newTask:()=>{},deleteTask:async()=>{},unavailableTaskIds:[],referenceTask:async()=>{},documentId:'',setDefaultGroup:async()=>{},groups:[],setConnections:async()=>{}});
function exitGroup(editor:NodeViewProps['editor'],pos:number){
 const resolved=editor.state.doc.resolve(pos);let groupDepth=resolved.depth;
 while(groupDepth>0&&resolved.node(groupDepth).type.name!=='recordGroup')groupDepth--;
 const after=groupDepth?resolved.after(groupDepth):pos+(editor.state.doc.nodeAt(pos)?.nodeSize??0);
 const next=editor.state.doc.nodeAt(after);
 const chain=editor.chain();if(next?.type.name!=='paragraph')chain.insertContentAt(after,{type:'paragraph'});
 chain.setTextSelection(after+1).focus().run();
}
function TaskView({node,getPos,editor}:NodeViewProps){
 const input=useRef<HTMLTextAreaElement>(null);const [menuPoint,setMenuPoint]=useState<CardPoint|null>(null);const [properties,setProperties]=useState(false);const deleting=useRef(false);const ctx=useContext(EditorContext);const {openTask,notify,bootstrap}=useApp();const {run}=useAction();
 useEffect(()=>()=>ctx.setComposing(String(node.attrs.taskId),false),[node.attrs.taskId]);
 const {data:task}=useQuery({queryKey:['task',String(node.attrs.taskId)],queryFn:()=>api<TaskDTO>('task',{id:node.attrs.taskId}),enabled:typeof node.attrs.draftTitle!=='string'&&!ctx.unavailableTaskIds.includes(String(node.attrs.taskId))&&queryClient.getQueryData(['task',String(node.attrs.taskId)])!==null});
 const provisional=!task&&typeof node.attrs.draftTitle==='string';
 const active=useRef(false);const displayed=typeof node.attrs.draftTitle==='string'?node.attrs.draftTitle:task?.title??'';const [text,setText]=useState(displayed);useEffect(()=>{if(!active.current)setText(displayed);},[displayed]);
 useEffect(()=>{if(provisional&&node.attrs.draftTitle==='')input.current?.focus();},[]);
 if(!provisional&&(!task||ctx.unavailableTaskIds.includes(String(node.attrs.taskId))))return<NodeViewWrapper className="deleted-task" contentEditable={false} style={{display:'none'}}/>;
 const pos=getPos(),group=typeof pos==='number'?editor.state.doc.resolve(pos).parent:null;
 const groupId=String(group?.attrs.groupId??'');
 const title=text;
 const edit=(value:string)=>{setText(value);const at=getPos(),current=typeof at==='number'?editor.state.doc.nodeAt(at):null;if(typeof at==='number'&&current&&current.attrs.taskId===node.attrs.taskId)editor.view.dispatch(editor.state.tr.setNodeMarkup(at,undefined,{...current.attrs,draftTitle:value,draftVersion:current.attrs.draftVersion??task?.version??null}).setMeta('addToHistory',false));};
 const remove=async()=>{if(deleting.current)return;deleting.current=true;try{
  await ctx.deleteTask(String(node.attrs.taskId));
 }finally{deleting.current=false;}};
 const deleteKey=(event:React.KeyboardEvent,empty=false)=>{if(event.nativeEvent.isComposing||event.nativeEvent.keyCode===229||event.ctrlKey||event.metaKey||event.altKey||event.shiftKey)return false;if((event.key==='Delete'||event.key==='Backspace')&&empty){event.preventDefault();event.stopPropagation();void run(remove);return true;}return false;};
 return<NodeViewWrapper data-task-id={node.attrs.taskId} className={`task-reference ${provisional?'is-provisional':''} ${task?.completed?'completed':''} ${task?.habitId?'is-habit':''}`} contentEditable={false} onContextMenu={(e:React.MouseEvent)=>{e.preventDefault();e.stopPropagation();setMenuPoint({x:e.clientX,y:e.clientY});}}>
 <div className="plan-task-row">{task?<input type="checkbox" checked={task.completed===true} aria-label={`完成 ${task.title}`} onKeyDown={e=>{deleteKey(e,true);}} onChange={()=>{void run(async()=>{await ctx.save();const latest=queryClient.getQueryData<TaskDTO>(['task',task.id])??task;await patchTask(latest,{completed:!latest.completed});});}}/>:<input type="checkbox" className="plan-pending-checkbox" checked={false} disabled aria-label="新事项完成框"/>}
 <textarea ref={input} className="task-title" aria-label={provisional?'新事项标题':'事项名称'} rows={Math.max(1,title.split('\n').length)} value={title}
 onFocus={()=>{active.current=true;}} onChange={e=>edit(e.target.value)} onCompositionStart={()=>ctx.setComposing(String(node.attrs.taskId),true)} onCompositionEnd={()=>ctx.setComposing(String(node.attrs.taskId),false)}
 onBlur={()=>{active.current=false;ctx.setComposing(String(node.attrs.taskId),false);const at=getPos(),current=typeof at==='number'?editor.state.doc.nodeAt(at):null;if(typeof at!=='number'||!current||current.attrs.taskId!==node.attrs.taskId)return;if(!title.trim()){if(provisional)editor.commands.deleteRange({from:at,to:at+current.nodeSize});else{setText(task?.title??'');editor.view.dispatch(editor.state.tr.setNodeMarkup(at,undefined,{...current.attrs,draftTitle:null,draftVersion:null}).setMeta('addToHistory',false));}}void ctx.save();}}

 onKeyDown={e=>{if(movePlanCaret(editor,e))return;if(deleteKey(e,!title.trim()))return;const action=planInputAction(e.key,e.shiftKey,e.nativeEvent.isComposing||e.nativeEvent.keyCode===229,title,e.currentTarget.selectionStart===title.length);if(action==='next'){e.preventDefault();ctx.newTask(groupId,String(node.attrs.taskId));void ctx.save();}else if(action==='exit'&&typeof pos==='number'){e.preventDefault();exitGroup(editor,pos);}}}/>
 {task?.hasRecordedTime&&<span className="task-meta">{Math.round(task.actualSeconds/60)} 分钟</span>}{task?.progressPercent!=null&&<span className="task-meta">{task.progressPercent}%</span>}
 </div>{task&&properties&&<div className="plan-inline-properties"><LiveTextarea aria-label="事项说明" rows={2} placeholder="说明、链接或图片 Markdown" value={task.reflection} onSave={reflection=>patchTask(task,{reflection})} onError={e=>notify(e.message)}/><label>开始<input type="datetime-local" aria-label="本次开始时间" defaultValue={task.scheduledStart?formatInTimeZone(task.scheduledStart,bootstrap.user.timezone,"yyyy-MM-dd'T'HH:mm"):''} onBlur={e=>{if(e.target.value)void run(()=>patchTask(task,{scheduledStart:timestamp(e.target.value.slice(0,10),e.target.value.slice(11,16),bootstrap.user.timezone)}));}}/></label><label>结束<input type="datetime-local" aria-label="本次结束时间" defaultValue={task.scheduledEnd?formatInTimeZone(task.scheduledEnd,bootstrap.user.timezone,"yyyy-MM-dd'T'HH:mm"):''} onBlur={e=>void run(()=>patchTask(task,{scheduledEnd:e.target.value?timestamp(e.target.value.slice(0,10),e.target.value.slice(11,16),bootstrap.user.timezone):null}))}/></label></div>}
 <ContextCard point={menuPoint} onClose={()=>setMenuPoint(null)}><button className="menu-item" onClick={()=>{setMenuPoint(null);ctx.newTask(groupId,String(node.attrs.taskId));}}>新建下一条事项</button><button className="menu-item" disabled={!task} onClick={()=>{setMenuPoint(null);setProperties(!properties);}}>编辑本次属性</button><button className="menu-item" onClick={()=>{setMenuPoint(null);if(task)openTask(task);}}>事项详情</button>{task?.habitId&&<button className="menu-item" onClick={()=>{setMenuPoint(null);ctx.newTask(groupId,task.id,title,true);void ctx.save();}}>替换为普通事项</button>}<button className="menu-item danger" onClick={()=>{setMenuPoint(null);void run(remove);}}>删除事项</button></ContextCard></NodeViewWrapper>;
}
function GroupView({node,updateAttributes,editor,getPos}:NodeViewProps){
 const ctx=useContext(EditorContext);const {run}=useAction();const [picker,setPicker]=useState(false);const [search,setSearch]=useState('');const [menu,setMenu]=useState<CardPoint|null>(null);const [connections,setConnections]=useState(false);
 const table=node.attrs.presentation==='table';const fields=(node.attrs.tableFields??[]) as string[];
 const options=useQuery({queryKey:['taskOptions',search],queryFn:()=>api<{id:string;title:string;recordDate:string|null}[]>('taskOptions',{q:search}),enabled:picker});
 const ids:string[]=[];node.forEach(child=>{if(child.type.name==='taskReference')ids.push(String(child.attrs.taskId));});

 const add=async()=>{ctx.newTask(String(node.attrs.groupId));};
 const convert=async()=>{
  const items=[];for(const id of ids){const task=queryClient.getQueryData<TaskDTO>(['task',id])??await api<TaskDTO>('task',{id});items.push({type:'taskItem',attrs:{checked:task.completed===true},content:[{type:'paragraph',content:task.title?[{type:'text',text:task.title}]:[]}]});}
  const pos=getPos();if(typeof pos==='number'){editor.view.dispatch(closeHistory(editor.state.tr));editor.commands.insertContentAt({from:pos,to:pos+node.nodeSize},{type:'taskList',attrs:{convertedTaskIds:ids},content:items.length?items:[{type:'taskItem',content:[{type:'paragraph'}]}]});editor.view.dispatch(closeHistory(editor.state.tr));}setMenu(null);
 };
 const connection=ctx.groups.find(g=>g.id===node.attrs.groupId);
 return<NodeViewWrapper data-group-id={node.attrs.groupId} onClick={(e:React.MouseEvent)=>{if(!node.childCount&&!(e.target as Element).closest('button,input,textarea'))void add();}} className={`record-group ${table?'as-table':''} ${node.childCount===0?'is-empty':''}`} onContextMenu={(e:React.MouseEvent)=>{if(e.defaultPrevented)return;e.preventDefault();e.stopPropagation();setMenu({x:e.clientX,y:e.clientY});}}>
 <div contentEditable={false} className="plan-frame-handle" data-drag-handle draggable aria-label="拖动计划框">⠿</div>
 <div className="group-list-view"><NodeViewContent className="task-list-content"/></div>
 {table&&<GroupTaskTable ids={ids} unavailableIds={ctx.unavailableTaskIds} fields={fields} sizing={node.attrs.tableSizing??{}} order={node.attrs.tableOrder??[]} onViewChange={updateAttributes} onDelete={ctx.deleteTask} onAdd={add} onContinue={add}/>}

 <ContextCard point={menu} onClose={()=>setMenu(null)}><button className="menu-item" onClick={()=>{setMenu(null);void add();}}>新建事项</button><button className="menu-item" onClick={()=>{setMenu(null);setConnections(true);}}>连接</button><button className="menu-item" onClick={()=>void run(async()=>{await ctx.setDefaultGroup(String(node.attrs.groupId));setMenu(null);})}>设为默认计划框</button><button className="menu-item" onClick={()=>{updateAttributes({presentation:table?'todo':'table'});setMenu(null);}}>{table?'切换为列表':'切换为表格'}</button><button className="menu-item" onClick={()=>{setMenu(null);setPicker(true);}}>引用已有事项</button><button className="menu-item" onClick={()=>void run(convert)}>转为普通清单</button><button className="menu-item danger" onClick={()=>{if(!window.confirm(`删除计划框将移除 ${ids.length} 条事项引用，可通过撤销恢复。其他有效引用保留。`))return;const pos=getPos();if(typeof pos==='number'){editor.view.dispatch(closeHistory(editor.state.tr));editor.commands.deleteRange({from:pos,to:pos+node.nodeSize});editor.view.dispatch(closeHistory(editor.state.tr));}setMenu(null);}}>删除计划框（{ids.length} 项）</button></ContextCard>
 <Modal open={connections} onOpenChange={setConnections} title="计划框连接"><p className="muted">框内事项继承连接；改期时保留的连接覆盖可在事项详情查看。</p><label><input type="checkbox" checked={connection?.calendarEnabled??true} onChange={e=>void run(()=>ctx.setConnections(String(node.attrs.groupId),e.target.checked,connection?.recordsEnabled??true))}/>日历</label><label><input type="checkbox" checked={connection?.recordsEnabled??true} onChange={e=>void run(()=>ctx.setConnections(String(node.attrs.groupId),connection?.calendarEnabled??true,e.target.checked))}/>总记录</label></Modal>
 <Modal open={picker} onOpenChange={setPicker} title="引用已有事项"><input aria-label="搜索已有事项" value={search} onChange={e=>setSearch(e.target.value)}/>{options.data?.map(t=><button key={t.id} onClick={()=>void run(async()=>{await ctx.referenceTask(String(node.attrs.groupId),t.id);setPicker(false);})}>{t.title}</button>)}</Modal>
 </NodeViewWrapper>;
}
function ChildView({node}:NodeViewProps){const {nodes,navigate}=useApp();const child=nodes.find(n=>n.id===node.attrs.documentId);return<NodeViewWrapper contentEditable={false}><button className="document-link" onClick={()=>child&&navigate({kind:'node',id:child.id})}><FileText size={18}/><span>{child?.title??'文档不可访问'}</span></button></NodeViewWrapper>;}
function ColumnsView(){return<NodeViewWrapper className="columns"><NodeViewContent/></NodeViewWrapper>;}
function ColumnView({node}:NodeViewProps){return<NodeViewWrapper className="column" style={{flex:`${node.attrs.width} 1 0`}}><NodeViewContent/></NodeViewWrapper>;}
function EmbeddedCalendar({deleteNode}:NodeViewProps){return<NodeViewWrapper contentEditable={false} className="embedded-view"><CalendarView embedded onRemove={deleteNode}/></NodeViewWrapper>;}
function EmbeddedRecords(){return<NodeViewWrapper contentEditable={false} className="embedded-view"><Records embedded/></NodeViewWrapper>;}
function CollectionView({node,updateAttributes}:NodeViewProps){const {nodes,navigate}=useApp();return<NodeViewWrapper contentEditable={false} className="embedded-collection"><select aria-label="文档集合文件夹" value={node.attrs.parentId??''} onChange={e=>updateAttributes({parentId:e.target.value||null})}><option value="">选择文件夹</option>{nodes.filter(n=>n.kind==='folder').map(n=><option key={n.id} value={n.id}>{n.title}</option>)}</select>{nodes.filter(n=>n.parentId===node.attrs.parentId&&!n.deletedAt).map(n=><button key={n.id} onClick={()=>navigate({kind:'node',id:n.id})}><FileText size={18}/>{n.title}</button>)}</NodeViewWrapper>;}
function HabitDefinitionView({node}:NodeViewProps){
 const {bootstrap,refresh}=useApp();const {run}=useAction();const habit=bootstrap.habits.find(h=>h.id===node.attrs.habitId);
 if(!habit)return<NodeViewWrapper contentEditable={false} className="muted">习惯定义已删除，历史记录保留</NodeViewWrapper>;
 const update=async(patch:Record<string,unknown>)=>{await api('updateHabit',{id:habit.id,...patch});await refresh();};
 return<NodeViewWrapper contentEditable={false} className="habit-definition"><input type="checkbox" aria-label={`启用 ${habit.title}`} checked={habit.enabled} onChange={()=>void run(()=>update({enabled:!habit.enabled}))}/><LiveInput className="habit-name" aria-label="习惯名称" value={habit.title} onSave={title=>update({title})} onError={()=>{}}/><Menu trigger={<button className="button subtle">{habit.kind==='duration'?`${habit.targetMinutes} 分钟`:'完成打卡'}</button>}><button className="menu-item" onClick={()=>void run(()=>update({kind:'check'}))}>完成打卡</button><button className="menu-item" onClick={()=>void run(()=>update({kind:'duration',targetMinutes:habit.targetMinutes??30}))}>累计时长</button>{habit.kind==='duration'&&<label className="form-field">目标分钟<input type="number" min="1" defaultValue={habit.targetMinutes??30} onBlur={e=>void run(()=>update({targetMinutes:Number(e.target.value)}))}/></label>}<label className="form-field">标签<input defaultValue={habit.tags.join(', ')} onBlur={e=>void run(()=>update({tags:e.target.value.split(/[,，]/).map(v=>v.trim()).filter(Boolean)}))}/></label><button className="menu-item danger" onClick={()=>void run(()=>update({deleted:true}))}>删除习惯定义</button></Menu></NodeViewWrapper>;
}

const attrs=(keys:Record<string,unknown>)=>Object.fromEntries(Object.entries(keys).map(([key,value])=>[key,{default:value}]));
export const RecordGroup=Node.create({name:'recordGroup',group:'block',content:'taskReference*',isolating:true,draggable:true,addAttributes:()=>attrs({nodeId:null,groupId:null,presentation:'todo',tableFields:['estimatedMinutes','actualSeconds'],tableSizing:{},tableOrder:[],borderColor:'#dedede',calendarEnabled:null,recordsEnabled:null}),parseHTML:()=>[{tag:'section[data-record-group]'}],renderHTML:({HTMLAttributes})=>['section',mergeAttributes(HTMLAttributes,{'data-record-group':''}),0],addNodeView:()=>ReactNodeViewRenderer(GroupView)});
export const TaskReference=Node.create({name:'taskReference',group:'block',atom:true,draggable:false,selectable:false,addAttributes:()=>attrs({nodeId:null,taskId:null,draftTitle:null,draftVersion:null}),parseHTML:()=>[{tag:'div[data-task-reference]'}],renderHTML:({HTMLAttributes})=>['div',mergeAttributes(HTMLAttributes,{'data-task-reference':''})],addNodeView:()=>ReactNodeViewRenderer(TaskView,{stopEvent:({event})=>event.target instanceof Element&&!!event.target.closest('input,textarea,select,button')})});
export const Columns=Node.create({name:'columns',group:'block',content:'column{2,3}',isolating:true,draggable:true,addAttributes:()=>attrs({nodeId:null}),parseHTML:()=>[{tag:'div[data-columns]'}],renderHTML:({HTMLAttributes})=>['div',mergeAttributes(HTMLAttributes,{'data-columns':''}),0],addNodeView:()=>ReactNodeViewRenderer(ColumnsView)});
export const Column=Node.create({name:'column',content:'block+',isolating:true,addAttributes:()=>attrs({nodeId:null,width:6}),parseHTML:()=>[{tag:'div[data-column]'}],renderHTML:({HTMLAttributes})=>['div',mergeAttributes(HTMLAttributes,{'data-column':''}),0],addNodeView:()=>ReactNodeViewRenderer(ColumnView,{attrs:({node})=>({style:`flex:${Number(node.attrs.width)||6} 1 0;min-width:0`})})});
function atom(name:string,component:Parameters<typeof ReactNodeViewRenderer>[0],defaults:Record<string,unknown>){return Node.create({name,group:'block',atom:true,draggable:true,addAttributes:()=>attrs({nodeId:null,...defaults}),parseHTML:()=>[{tag:`div[data-${name}]`}],renderHTML:({HTMLAttributes})=>['div',mergeAttributes(HTMLAttributes,{[`data-${name}`]:''})],addNodeView:()=>ReactNodeViewRenderer(component)});}
export const ChildDocument=atom('childDocument',ChildView,{documentId:null});
export const CalendarNode=atom('calendarView',EmbeddedCalendar,{viewKey:'calendar'});
export const RecordsNode=atom('recordView',EmbeddedRecords,{viewKey:'records'});
export const CollectionNode=atom('documentCollection',CollectionView,{parentId:null,presentation:'gallery'});
export const HabitDefinitionNode=atom('habitDefinitionReference',HabitDefinitionView,{habitId:null});
