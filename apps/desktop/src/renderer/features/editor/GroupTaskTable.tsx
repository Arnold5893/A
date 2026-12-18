import { useMemo, useState, useRef, type ReactNode } from 'react';
import { useQueries } from '@tanstack/react-query';
import { useReactTable, getCoreRowModel, type ColumnDef, type ColumnSizingState } from '@tanstack/react-table';
import type { TaskDTO } from '../../../../../../packages/contracts/index.js';
import { api, queryClient, useApp } from '../../lib/api';
import { TaskTable } from '../../components/TaskTable';
import { TaskPropertyCell, taskColumns } from '../../components/TaskPropertyCell';
import { Menu } from '../../components/ui';
import { ContextCard, type CardPoint } from '../../components/ContextCard';

type Property=typeof taskColumns[number][0];
export function GroupTaskTable({ids,unavailableIds,fields,sizing,order,onViewChange,onDelete,onAdd,onContinue,draftRow}:{ids:string[];unavailableIds:string[];fields:string[];sizing:ColumnSizingState;order:string[];onViewChange:(patch:Record<string,unknown>)=>void;onDelete:(id:string)=>Promise<void>;onAdd:()=>Promise<void>;onContinue:(id:string,title:string)=>Promise<void>;draftRow?:ReactNode}){
 const {notify,openTask}=useApp();const [context,setContext]=useState<{point:CardPoint;task:TaskDTO}|null>(null);const [columnPoint,setColumnPoint]=useState<CardPoint|null>(null);
 const tasks=useQueries({queries:ids.filter(id=>!unavailableIds.includes(id)).map(id=>({queryKey:['task',id],queryFn:()=>api<TaskDTO>('task',{id}),initialData:queryClient.getQueryData<TaskDTO>(['task',id]),enabled:queryClient.getQueryData(['task',id])!==null}))});
 const continuation=useRef(onContinue);continuation.current=onContinue;
 const stableData=useRef<TaskDTO[]>([]);const nextData=tasks.flatMap(task=>task.data?[task.data]:[]);
 if(nextData.length!==stableData.current.length||nextData.some((task,index)=>task!==stableData.current[index]))stableData.current=nextData;
 const data=stableData.current;
 const visible=useMemo(()=>['completed','title',...fields.filter(key=>!['completed','title'].includes(key)&&taskColumns.some(column=>column[0]===key))] as Property[],[fields]);
 const columns=useMemo<ColumnDef<TaskDTO>[]>(()=>visible.map(key=>{const column=taskColumns.find(column=>column[0]===key)!;return{id:key,header:column[1],size:sizing[key]??column[2],minSize:key==='completed'?70:90,accessorFn:task=>task[key],cell:({row})=><TaskPropertyCell task={row.original} property={key} showOpen={false} quietEmptyRestore onEnter={title=>continuation.current(row.original.id,title)}/>};}),[visible,sizing]);
 const table=useReactTable({data,columns,getCoreRowModel:getCoreRowModel(),columnResizeMode:'onChange',state:{columnSizing:sizing,columnOrder:order.filter(id=>visible.includes(id as Property))},onColumnSizingChange:next=>onViewChange({tableSizing:typeof next==='function'?next(sizing):next})});
 const perform=async(action:()=>Promise<void>)=>{try{await action();}catch(error){notify((error as Error).message);}};
 return <div className="group-task-table" contentEditable={false} onKeyDown={e=>{
   if(e.nativeEvent.isComposing||e.nativeEvent.keyCode===229||e.ctrlKey||e.metaKey||e.altKey||e.shiftKey||!['Delete','Backspace'].includes(e.key))return;
   const input=e.target;if(!(input instanceof HTMLInputElement)||!(input.type==='checkbox'||input.closest('.title-cell')&&!input.value.trim()))return;
   const id=input.closest('tr')?.querySelector<HTMLElement>('[data-task-id]')?.dataset.taskId;if(!id)return;e.preventDefault();e.stopPropagation();void perform(()=>onDelete(id));
  }} onContextMenu={event=>event.stopPropagation()}>
  <TaskTable table={table} draftRow={draftRow} onColumnOrder={tableOrder=>onViewChange({tableOrder})} headerMenu={(id,label)=><Menu trigger={<button type="button" className="column-heading-trigger" aria-label={`${label}列菜单`}>{label}</button>}>{!['title','completed'].includes(id)&&<button className="menu-item" onClick={()=>onViewChange({tableFields:fields.filter(key=>key!==id)})}>隐藏该列</button>}{taskColumns.filter(column=>!visible.includes(column[0])).map(column=><button key={column[0]} className="menu-item" onClick={()=>onViewChange({tableFields:[...fields,column[0]]})}>显示：{column[1]}</button>)}</Menu>} onAdd={()=>void perform(onAdd)} addLabel="在下方新增行" onAddColumn={event=>setColumnPoint({x:event.clientX,y:event.clientY})} onRowContextMenu={(event,task)=>{event.preventDefault();event.stopPropagation();setContext({point:{x:event.clientX,y:event.clientY},task});}}/>
  {tasks.some(task=>task.isError&&task.data!==null)&&<p className="error">部分事项暂时无法读取，请重试。<button onClick={()=>tasks.forEach(task=>void task.refetch())}>重试</button></p>}
  <ContextCard point={columnPoint} onClose={()=>setColumnPoint(null)}>{taskColumns.filter(column=>!visible.includes(column[0])).map(column=><button className="menu-item" key={column[0]} onClick={()=>{onViewChange({tableFields:[...fields,column[0]]});setColumnPoint(null);}}>{column[1]}</button>)}{visible.length===taskColumns.length&&<span className="menu-label">已显示全部属性</span>}</ContextCard>
  <ContextCard point={context?.point??null} onClose={()=>setContext(null)}><button className="menu-item" onClick={()=>{if(context)openTask(context.task,false);setContext(null);}}>事项详情</button><button className="menu-item" onClick={()=>{setContext(null);void perform(onAdd);}}>新建事项</button></ContextCard>
 </div>;
}
