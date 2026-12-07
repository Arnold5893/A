import { createContext, useContext, useState } from 'react';
import { QueryClient, useQuery, useQueryClient } from '@tanstack/react-query';
import type { BootstrapDTO, Bridge, Operation, TaskDTO, TreeNode } from '../../../../../packages/contracts/index.js';
declare global { interface Window { aDesktop?: Bridge } }
export const queryClient = new QueryClient({defaultOptions:{queries:{retry:1,refetchOnWindowFocus:false},mutations:{retry:false}}});
export const bridge=()=>{if(!window.aDesktop)throw new Error('请通过 A 桌面应用打开');return window.aDesktop;};
export class ApiError extends Error {}
const documentFlushers=new Map<string,()=>Promise<void>>();
export function registerDocumentFlusher(id:string,flush:()=>Promise<void>){documentFlushers.set(id,flush);return()=>{documentFlushers.delete(id);};}
export async function api<T>(operation:Operation,input:Record<string,unknown>={}):Promise<T>{const response=await bridge().request<{data:T}>(operation,input);return response.data;}
export async function openCreatedNode(node:TreeNode,navigate:(route:Route)=>void){
 const [bootstrap,document]=await Promise.all([api<BootstrapDTO>('bootstrap'),node.kind==='document'?api<import('../../../../../packages/contracts/index.js').DocumentDTO>('document',{id:node.id}):Promise.resolve(null)]);
 if(document)queryClient.setQueryData(['document',node.id],document);
 queryClient.setQueryData(['bootstrap'],bootstrap);
 navigate({kind:'node',id:node.id});
}
export async function listApi<T>(operation:Operation,input:Record<string,unknown>={}):Promise<{data:T[];meta:{nextCursor:string|null;totalCount?:number}}>{return bridge().request(operation,input);}
export async function allTasks(operation:'calendar'|'records'|'sharedRecords',input:Record<string,unknown>={}){const tasks:TaskDTO[]=[];let cursor:string|null=null;do{const page: {data:TaskDTO[];meta:{nextCursor:string|null}}=await listApi<TaskDTO>(operation,{...input,limit:200,...(cursor?{cursor}:{})});tasks.push(...page.data);cursor=page.meta.nextCursor;}while(cursor);cacheTasks(tasks);return tasks;}
export function cacheTasks(tasks:TaskDTO[]){for(const task of tasks){const current=queryClient.getQueryData<TaskDTO>(['task',task.id]);if(!current||task.version>=current.version)queryClient.setQueryData(['task',task.id],task.reflectionComplete===false&&current?.reflectionComplete!==false&&current?.version===task.version?{...task,reflection:current.reflection,reflectionComplete:current.reflectionComplete}:task);}}
export function invalidate(){void queryClient.invalidateQueries({predicate:q=>q.queryKey[0]!=='task'});}
const taskWrites=new Map<string,Promise<unknown>>();
export async function patchTask(task:TaskDTO,patch:Record<string,unknown>){
 if(patch.title!==undefined&&typeof patch.title==='string'&&!patch.title.trim()){return queryClient.getQueryData<TaskDTO>(['task',task.id])??task;}
 if(patch.recordDate===null&&task.dailyDocumentId){if(!window.confirm('清除日期会将事项移出每日计划，已有记录会保留；之后可在总记录中查看或重新设置日期。是否继续？'))return task;patch={...patch,confirmClearDate:true};}
 const previous=taskWrites.get(task.id)??Promise.resolve();
 const operation=previous.catch(()=>{}).then(async()=>{
   if(patch.recordDate!==undefined||patch.scheduledStart!==undefined||patch.targetDocumentId!==undefined)for(const flush of documentFlushers.values())await flush();
   const cached=queryClient.getQueryData<TaskDTO|null>(['task',task.id]);if(cached===null)return task;
   const latest=cached&&cached.version>=task.version?cached:task;
   const optimistic={...latest,...Object.fromEntries(Object.entries(patch).filter(([key])=>['completed','title','recordDate','scheduledStart','scheduledEnd','progressPercent','reflection'].includes(key)))};
   publishTask(optimistic);
   try{const result=await api<TaskDTO>('updateTask',{id:task.id,expectedVersion:latest.version,clientMutationId:crypto.randomUUID(),...patch});publishTask(result);invalidate();if(result.undoToken)window.dispatchEvent(new CustomEvent('a:task-moved',{detail:result}));return result;}

   catch(error){publishTask(latest);void queryClient.invalidateQueries({queryKey:['task',task.id]});throw error;}
 });
 taskWrites.set(task.id,operation);
 try{return await operation;}finally{if(taskWrites.get(task.id)===operation)taskWrites.delete(task.id);}
}
export async function flushTaskWrites(taskId:string){await taskWrites.get(taskId)?.catch(()=>{});}
export async function removeTask(taskId:string){
 const previous=taskWrites.get(taskId)??Promise.resolve();
 const operation=previous.catch(()=>{}).then(async()=>{
  if(queryClient.getQueryData(['task',taskId])===null)return;
  for(const flush of documentFlushers.values())await flush();
  await api('deleteTask',{id:taskId});
  queryClient.setQueryData(['task',taskId],null);
  invalidate();
 });
 taskWrites.set(taskId,operation);
 try{await operation;}finally{if(taskWrites.get(taskId)===operation)taskWrites.delete(taskId);}
}
export function publishTask(task:TaskDTO){
 queryClient.setQueryData(['task',task.id],task);
 const update=(value:unknown):unknown=>{
   if(Array.isArray(value))return value.map(item=>item&&typeof item==='object'&&'id'in item&&item.id===task.id?task:item);
   if(value&&typeof value==='object'){
     if('pages'in value)return {...value,pages:(value.pages as unknown[]).map(update)};
     if('data'in value)return {...value,data:update(value.data)};
     if('tasks'in value)return {...value,tasks:update(value.tasks)};
   }
   return value;
 };
 for(const key of ['calendar','records','sharedRecords','document'])queryClient.setQueriesData({queryKey:[key]},update);
}
export type Route={kind:'today'|'calendar'|'records'|'analytics'|'habits'|'trash'|'node'|'shared';id?:string};
export interface AppContextValue { bootstrap:BootstrapDTO; route:Route; navigate:(route:Route)=>void; openTask:(task:TaskDTO,comments?:boolean,sharedOwner?:string)=>void; notify:(message:string)=>void; refresh:()=>Promise<unknown>; nodes:TreeNode[]; }
export const AppContext=createContext<AppContextValue|null>(null);
export function useApp(){const ctx=useContext(AppContext);if(!ctx)throw new Error('App context unavailable');return ctx;}
export function useTask(initial:TaskDTO){const app=useApp();return useQuery({queryKey:['task',initial.id],queryFn:()=>api<TaskDTO>(app.route.kind==='shared'?'sharedTask':'task',app.route.kind==='shared'?{ownerId:app.route.id,id:initial.id}:{id:initial.id}),initialData:initial}).data;}
export function useAction(){const {notify}=useApp();const [pending,setPending]=useState(false);const client=useQueryClient();const run=async<T,>(fn:()=>Promise<T>):Promise<T|undefined>=>{setPending(true);try{return await fn();}catch(e){notify(e instanceof Error?e.message:'操作失败');return undefined;}finally{setPending(false);}};return{run,pending,client};}
