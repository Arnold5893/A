import type {RecordDateFilter} from '../../../../../../packages/records/date-filter.js';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, queryClient, useApp } from '../../lib/api';
import type { RelativeDateFilter } from './folder-date-filter';
export type FolderBrowse={view:'list'|'gallery';grouping:'time'|'none';groupingByView:Record<'list'|'gallery','time'|'none'>;expanded:Record<string,boolean>;search:string;start:string|null;end:string|null;relativeDate:RelativeDateFilter|null;dateFilter?:RecordDateFilter;scrollTop:number};
const writeQueues=new Map<string,Promise<unknown>>();
const defaults:FolderBrowse={view:'list',grouping:'time',groupingByView:{list:'time',gallery:'time'},expanded:{},search:'',start:null,end:null,relativeDate:null,scrollTop:0};
// Seed both views from the old shared preference once; future edits affect only the active view.
const normalize=(settings?:Partial<FolderBrowse>):FolderBrowse=>({...defaults,...settings,groupingByView:{list:settings?.grouping??'time',gallery:settings?.grouping??'time',...settings?.groupingByView}});
export function useFolderBrowse(id:string){
 const {notify}=useApp();const contextKey=`folder-browser:${id}`,key=['preference',contextKey];
 const cached=queryClient.getQueryData<{settings:Partial<FolderBrowse>}>(key);
 const [state,setState]=useState<FolderBrowse>(()=>normalize(cached?.settings)),[ready,setReady]=useState(!!cached);
 const latest=useRef(state),leaving=useRef(false),timer=useRef<ReturnType<typeof setTimeout>|null>(null),saved=useRef(cached?JSON.stringify(state):'');
 const query=useQuery({queryKey:key,queryFn:()=>api<{settings:Partial<FolderBrowse>}|null>('preference',{contextKey})});
 useEffect(()=>{if(ready||!query.isSuccess)return;const value=normalize(query.data?.settings);latest.current=value;saved.current=JSON.stringify(value);setState(value);setReady(true);},[query.isSuccess,query.data,ready]);
 const flush=()=>{if(timer.current)clearTimeout(timer.current);const snapshot=latest.current,serialized=JSON.stringify(snapshot);if(!ready||serialized===saved.current)return writeQueues.get(contextKey)??Promise.resolve();const operation=(writeQueues.get(contextKey)??Promise.resolve()).catch(()=>{}).then(()=>api('savePreference',{contextKey,...snapshot}));writeQueues.set(contextKey,operation);void operation.then(()=>{saved.current=serialized;}).catch(error=>notify((error as Error).message)).finally(()=>{if(writeQueues.get(contextKey)===operation)writeQueues.delete(contextKey);});return operation;};
 const remember=(next:FolderBrowse,render=true)=>{latest.current=next;queryClient.setQueryData(key,{settings:next});if(render)setState(next);if(timer.current)clearTimeout(timer.current);timer.current=setTimeout(flush,250);};
 const patch=(value:Partial<FolderBrowse>)=>{remember({...latest.current,...value});void flush().catch(()=>{});};
 useLayoutEffect(()=>{if(!ready)return;leaving.current=false;const canvas=document.querySelector<HTMLElement>('.canvas');if(!canvas)return;canvas.scrollTop=latest.current.scrollTop;const scroll=()=>{if(!leaving.current)remember({...latest.current,scrollTop:canvas.scrollTop},false);};canvas.addEventListener('scroll',scroll,{passive:true});return()=>{canvas.removeEventListener('scroll',scroll);flush();};},[ready,id]);
 const beforeOpen=async()=>{const canvas=document.querySelector<HTMLElement>('.canvas');if(canvas)remember({...latest.current,scrollTop:canvas.scrollTop},false);leaving.current=true;await flush().catch(()=>{});if(canvas)canvas.scrollTop=0;};
 return {state,patch,ready,error:query.error,retry:query.refetch,beforeOpen};
}
