import type { TaskDTO } from '../../../../../packages/contracts/index.js';
import { ExternalLink } from 'lucide-react';
import { api, patchTask, useApp, useAction, invalidate, publishTask } from '../lib/api';
import { DatePicker } from './ui';
import { LiveInput } from './LiveInput';
import { DiscussionButton } from './Discussion';
import { coreProperties, type PropertyId } from '../../../../../packages/records/properties.js';
import { formatDuration, minutesText } from '../../../../../packages/records/duration.js';
export const taskColumns=coreProperties.map(property=>[property.id,property.label,property.width]as const);
export function EditCell({value,onSave,placeholder='',type='text',readOnly=false,onEnter,min,max,label,preserveNonempty=false,quietEmptyRestore=false}:{value:string|number|null;onSave:(v:string)=>Promise<unknown>;placeholder?:string;type?:string;readOnly?:boolean;onEnter?:(value:string)=>Promise<unknown>;min?:number;max?:number;label?:string;preserveNonempty?:boolean;quietEmptyRestore?:boolean}){const {notify}=useApp();return<LiveInput preserveNonempty={preserveNonempty} aria-label={label} className="cell-input" value={value} onSave={onSave} onError={e=>{if(!quietEmptyRestore||!e.message.startsWith('已恢复原标题'))notify(e.message);}} placeholder={placeholder} type={type} readOnly={readOnly} min={min} max={max} onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing&&e.nativeEvent.keyCode!==229){e.preventDefault();(e.target as HTMLInputElement).blur();if(onEnter)void onEnter((e.target as HTMLInputElement).value).catch(e=>notify(e.message));}}}/>;}
export function TaskPropertyCell({task:t,property:key,sharedOwner,onEnter,comments=false,showOpen=true,quietEmptyRestore=false,allowDateTextInput=true}:{task:TaskDTO;property:PropertyId;sharedOwner?:string;onEnter?:(value:string)=>Promise<unknown>;comments?:boolean;showOpen?:boolean;quietEmptyRestore?:boolean;allowDateTextInput?:boolean}){
 const {bootstrap,nodes,openTask}=useApp();const {run}=useAction();const update=(task:TaskDTO,patch:Record<string,unknown>)=>patchTask(task,patch);
   if(key==='completed')return<input type="checkbox" aria-label={`完成 ${t.title}`} checked={t.completed===true} disabled={!!sharedOwner} onChange={()=>void run(()=>update(t,{completed:!t.completed}))}/>;
  if(key==='recordDate')return<DatePicker allowTextInput={allowDateTextInput} value={t.recordDate} zone={bootstrap.user.timezone} placeholder="" disabled={!!sharedOwner} onChange={v=>void run(()=>update(t,{recordDate:v}))}/>;
  if(key==='title')return<div className="title-cell" data-task-id={t.id} data-habit={t.habitId?'true':undefined}><EditCell preserveNonempty={!!t.title.trim()} quietEmptyRestore={quietEmptyRestore} label={taskColumns.find(column=>column[0]===key)?.[1]} value={t.title} readOnly={!!sharedOwner} onEnter={sharedOwner?undefined:onEnter} onSave={v=>update(t,{title:v})}/><DiscussionButton task={t} sharedOwner={sharedOwner}/>{showOpen&&<button className="row-open" aria-label="打开事项详情" onClick={()=>openTask(t,comments,sharedOwner)}><ExternalLink size={12}/>打开</button>}</div>;
  if(key==='reflection'&&t.reflectionComplete===false)return<button className="cell-note-preview" onClick={()=>openTask(t,comments,sharedOwner)}>查看完整图文说明</button>;
  if(key==='actualSeconds'){
   // 多段与起止时间的用时无法在一个单元格里编辑，交给详情；单段则直接填时长（支持 15 / 15 分钟 / 1 小时 30 分）。
   const label=taskColumns.find(column=>column[0]===key)?.[1];
   const legacy=t.entries?.find(entry=>entry.rawText&&!entry.durationSeconds)?.rawText;
   if(t.timeEntryCount>1||t.entries?.some(entry=>entry.startedAt||entry.endedAt))return<button className="cell-duration" onClick={()=>openTask(t,comments,sharedOwner)}>{formatDuration(t.actualSeconds)}{t.timeEntryCount>1?` · ${t.timeEntryCount} 段`:""}{legacy?' · 待修正':''}</button>;
   return<EditCell label={label} value={t.hasRecordedTime?(legacy??minutesText(t.actualSeconds)):null} readOnly={!!sharedOwner} onSave={async v=>{const result=await api<TaskDTO>('manualDuration',{id:t.id,value:v});publishTask(result);invalidate();}}/>;
  }
  if(key==='tags')return sharedOwner?<div className="tags">{t.tags.map(tag=><span className="tag" key={tag.id}>{tag.name}</span>)}</div>:<EditCell label={taskColumns.find(column=>column[0]===key)?.[1]} value={t.tags.map(tag=>tag.name).join(', ')} onSave={v=>update(t,{tags:v.split(/[,，]/).map(s=>s.trim()).filter(Boolean)})}/>;
  if(key==='linkedDocumentLabel')return sharedOwner?<span className="relation-label">{t.linkedDocumentLabel}</span>:<select className={`relation-select ${!t.linkedDocumentId?'is-empty':''}`} aria-label="关联资料" value={t.linkedDocumentId??''} onChange={e=>void run(()=>update(t,{linkedDocumentId:e.target.value||null}))}><option value="">无</option>{nodes.filter(n=>n.kind==='document'&&!n.deletedAt).map(n=><option key={n.id} value={n.id}>{n.title}</option>)}</select>;
  if(key==='estimatedMinutes')return<EditCell label={taskColumns.find(column=>column[0]===key)?.[1]} value={t.estimatedRaw??t.estimatedMinutes} readOnly={!!sharedOwner} onSave={v=>update(t,{estimatedMinutes:v.trim()&&Number.isFinite(Number(v))?Number(v):null,estimatedRaw:v.trim()&&!Number.isFinite(Number(v))?v:null})}/>;
  return<EditCell label={taskColumns.find(column=>column[0]===key)?.[1]} value={t[key]as string|number|null} readOnly={!!sharedOwner} onSave={v=>update(t,{[key]:v||null})}/>;
}
