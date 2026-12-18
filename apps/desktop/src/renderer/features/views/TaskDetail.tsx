import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { X, Trash2, FileText } from 'lucide-react';
import type { TaskDTO, Json } from '../../../../../../packages/contracts/index.js';
import { coreProperties, coreProperty, isFixedProperty, resolvePropertyOrder, type PropertyKind } from '../../../../../../packages/records/properties.js';
import { api, publishTask, invalidate, patchTask, queryClient, useAction, useApp } from '../../lib/api';
import { DatePicker, IconButton } from '../../components/ui';
import { LiveInput } from '../../components/LiveInput';
import { TimeField, type TimeFieldValue } from '../../components/TimeField';
import { PropertyIcon } from '../../components/property-icons';
import { TaskNotes } from '../editor/TaskNotes';
import { LiveTextarea } from '../../components/LiveTextarea';
import { Discussion } from '../../components/Discussion';

type Preference={order?:string[];names?:Record<string,string>;deletedColumns?:string[]};

export function TaskDetail({initial,withComments=false,sharedOwner,onClose}:{initial:TaskDTO;withComments?:boolean;sharedOwner?:string;onClose:()=>void}){
 const {bootstrap,navigate,nodes}=useApp();
 const {run}=useAction();
 const [error,setError]=useState('');
 const zone=bootstrap.user.timezone;
 const query=useQuery({queryKey:sharedOwner?['sharedTask',sharedOwner,bootstrap.cloudUser?.id,initial.id]:['task',initial.id],refetchInterval:sharedOwner?15000:false,queryFn:()=>api<TaskDTO>(sharedOwner?'sharedTask':'task',sharedOwner?{ownerId:sharedOwner,id:initial.id}:{id:initial.id}),initialData:initial,staleTime:0});
 const task=query.data;const readonly=!!sharedOwner;
 useEffect(()=>{if(task.reflectionComplete===false)void query.refetch();},[task.reflectionComplete,task.version]);
 // 详情页与表格共用同一份属性布局：顺序、改名、删除都从这里来，避免详情页固定写死一套字段。
 const ctx=sharedOwner?`shared-${sharedOwner}`:'records';
 const preference=useQuery({queryKey:['preference',ctx],queryFn:()=>api<{settings:Preference}|null>('preference',{contextKey:ctx})});
 const fields=bootstrap.fields??[];
 const layout=preference.data?.settings;
 const deleted=layout?.deletedColumns??[];
 const available=useMemo(()=>[...coreProperties.map(property=>property.id),...fields.map(field=>field.id)].filter(id=>isFixedProperty(id)||!deleted.includes(id)),[fields,deleted]);
 const order=useMemo(()=>resolvePropertyOrder(layout?.order,available).filter(id=>id!=='title'),[layout?.order,available]);
 const labelOf=(id:string)=>layout?.names?.[id]??coreProperty(id)?.label??fields.find(field=>field.id===id)?.name??id;
 // 图标按类型给：内置属性在注册表里，自建属性用字段类型，两边同一套视觉。
 const kindOf=(id:string):PropertyKind=>(coreProperty(id)?.kind??fields.find(field=>field.id===id)?.type??'text') as PropertyKind;
 const save=async(patch:Record<string,unknown>)=>{setError('');try{await patchTask(task,patch);}catch(e){setError((e as Error).message);throw e;}};
 const saveActualTime=async(next:TimeFieldValue)=>{
  const result=await api<TaskDTO>('manualTime',{id:task.id,...(next.mode==='duration'?{durationSeconds:next.seconds}:{startedAt:next.start,endedAt:next.end})});
  publishTask(result);invalidate();
 };
 const savePlannedTime=async(next:TimeFieldValue)=>{
  const minutes=next.seconds==null?null:Math.round(next.seconds/60);
  await save(next.mode==='duration'?{estimatedMinutes:minutes,scheduledStart:null,scheduledEnd:null}:{scheduledStart:next.start,scheduledEnd:next.end,estimatedMinutes:minutes});
 };

 const customEditor=(id:string)=>{
  const field=fields.find(item=>item.id===id)!;const value=task.customValues[id];
  const write=(next:Json)=>save({customValues:{...task.customValues,[id]:next}});
  if(field.type==='checkbox')return<input type="checkbox" checked={value===true} disabled={readonly} onChange={()=>void run(()=>write(!(value===true)))}/>;
  if(field.type==='date')return<DatePicker zone={zone} value={typeof value==='string'?value:null} disabled={readonly} onChange={next=>void run(()=>write(next))}/>;
  if(field.type==='select')return<select value={String(value??'')} disabled={readonly} onChange={e=>void run(()=>write(e.target.value||null))}><option value="">空白</option>{field.options.map(option=><option key={option} value={option}>{option}</option>)}</select>;
  if(field.type==='relation')return<select value={typeof value==='string'?value:''} disabled={readonly} onChange={e=>void run(()=>write(e.target.value||null))}><option value="">空白</option>{nodes.filter(node=>node.kind==='document'&&!node.deletedAt).map(node=><option key={node.id} value={node.id}>{node.title}</option>)}</select>;
  if(field.type==='multi'){const list=Array.isArray(value)?value.map(String):[];return<span className="tag-picker">{field.options.map(option=><label key={option}><input type="checkbox" checked={list.includes(option)} disabled={readonly} onChange={()=>void run(()=>write(list.includes(option)?list.filter(item=>item!==option):[...list,option]))}/>{option}</label>)}</span>;}
  const text=value===null||value===undefined?'':Array.isArray(value)?value.join(', '):typeof value==='boolean'?String(value):String(value);
  return<LiveInput value={text} readOnly={readonly} type={field.type==='number'?'number':field.type==='url'?'url':'text'} onError={e=>setError(e.message)} onSave={next=>write(field.type==='number'?(next.trim()?Number(next):null):field.type==='multi'?next.split(/[,，]/).map(item=>item.trim()).filter(Boolean):next)}/>;
 };

 const property=(id:string)=>{
  if(id==='recordDate')return<DatePicker zone={zone} value={task.recordDate} disabled={readonly} onChange={value=>void run(()=>save({recordDate:value}))}/>;
  if(id==='completed')return<input type="checkbox" aria-label="完成" checked={task.completed===true} disabled={readonly} onChange={()=>void run(()=>save({completed:!task.completed}))}/>;
  // 计划与实际用时共用一套口径：折叠显示当前值，展开后选「时长」或「起止时间」。
  // 记录有日期时，起止时间只填时分，日期沿用记录本身；没有日期的记录才需要填完整时间。
  if(id==='estimatedMinutes')return<TimeField label="计划时长" emptyLabel="添加计划" startLabel="计划开始" endLabel="计划结束" date={task.recordDate} zone={zone} disabled={readonly} value={{mode:task.scheduledStart?'interval':'duration',seconds:task.estimatedMinutes==null?null:task.estimatedMinutes*60,start:task.scheduledStart,end:task.scheduledEnd}} onSave={savePlannedTime}/>;
  if(id==='actualSeconds')return<TimeField label="实际用时" emptyLabel="添加用时" startLabel="实际开始" endLabel="实际结束" date={task.recordDate} zone={zone} disabled={readonly} value={{mode:task.entries?.[0]?.startedAt?'interval':'duration',seconds:task.hasRecordedTime?task.actualSeconds:null,start:task.entries?.[0]?.startedAt??null,end:task.entries?.[0]?.endedAt??null}} onSave={saveActualTime}/>;
  if(id==='tags')return<input defaultValue={task.tags.map(tag=>tag.name).join(', ')} placeholder="用逗号分隔" readOnly={readonly} onBlur={event=>{const tags=event.target.value.split(/[,，]/).map(item=>item.trim()).filter(Boolean);if(tags.join(',')!==task.tags.map(tag=>tag.name).join(','))void run(()=>save({tags}));}}/>;
  if(id==='linkedDocumentLabel')return readonly?<span className="detail-static">{task.linkedDocumentLabel??''}</span>:<select value={task.linkedDocumentId??''} onChange={event=>void run(()=>save({linkedDocumentId:event.target.value||null}))}><option value="">空白</option>{nodes.filter(node=>node.kind==='document'&&!node.deletedAt).map(node=><option value={node.id} key={node.id}>{node.title}</option>)}</select>;
  if(id==='reflection')return<TaskNotes label="反思与记录" value={task.reflection} readonly={readonly} loading={task.reflectionComplete===false} onSave={reflection=>save({reflection:reflection||null})} onError={e=>setError(e.message)}/>;
  return customEditor(id);
 };
 const wide=(id:string)=>id==='reflection';

 return <div className="detail-scrim" onMouseDown={event=>{if(event.target===event.currentTarget)onClose();}}>
  <aside className="task-detail" role="dialog" aria-label="事项详情">
   <header><FileText size={17}/><span className="spacer"/><IconButton label="关闭事项详情" onClick={onClose}><X size={19}/></IconButton></header>
   <div className="detail-content">
    {query.error&&<div className="error">{query.error.message}</div>}
    <LiveTextarea preserveNonempty className="detail-title" aria-label="事项标题" value={task.title} readOnly={readonly} onSave={title=>save({title})} onError={e=>setError(e.message)} rows={2}/>
    {error&&<div className="error">{error}</div>}
    <div className="detail-properties">
     {order.map(id=><div className={`detail-property ${wide(id)?'is-wide':''}`} key={id} data-property={id}>
      <span className="detail-property-label"><PropertyIcon kind={kindOf(id)}/>{labelOf(id)}</span>
      <div className="detail-property-control">{property(id)}</div>
     </div>)}
     {!order.length&&<p className="detail-help">所有可选属性都被删除了，可以在总记录的「属性管理」里恢复。</p>}
    </div>
    {!readonly&&<>{!task.dailyDocumentId&&<div className="detail-connections"><label><input type="checkbox" checked={task.directCalendar??false} onChange={event=>void run(()=>save({directCalendar:event.target.checked}))}/>直接加入日历</label><label><input type="checkbox" checked={task.directRecords??false} onChange={event=>void run(()=>save({directRecords:event.target.checked}))}/>直接加入总记录</label></div>}{task.linkedDocumentId&&<button className="document-link" onClick={()=>{navigate({kind:'node',id:task.linkedDocumentId!});onClose();}}><FileText size={16}/>{task.linkedDocumentLabel}</button>}</>}
    {withComments&&<Discussion taskId={task.id} sharedOwner={sharedOwner}/>}
   </div>
   {!readonly&&<footer><button className="button subtle danger" onClick={()=>void run(async()=>{await api('deleteTask',{id:task.id});queryClient.setQueryData(['task',task.id],null);invalidate();onClose();})}><Trash2 size={15}/>删除事项</button><span className="spacer"/><button className="button" onClick={onClose}>关闭</button></footer>}
  </aside>
 </div>;
}
