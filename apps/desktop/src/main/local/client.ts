import {Worker} from 'node:worker_threads';
import {join} from 'node:path';
import {app} from 'electron';
let worker:Worker|undefined;let sequence=0;
const pending=new Map<number,{resolve:(value:unknown)=>void;reject:(error:Error)=>void}>();
export async function openLocal(directory:string){
 if(worker)return;
 const backupIntervalMs=!app.isPackaged&&process.env.A_TEST_BACKUP_INTERVAL_MS?Math.max(1000,Number(process.env.A_TEST_BACKUP_INTERVAL_MS)||1800000):1800000;
 worker=new Worker(join(import.meta.dirname,'local-worker.js'),{workerData:{directory,backupIntervalMs}});
 try{await new Promise<void>((resolve,reject)=>{
  worker!.on('message',(message:{ready?:boolean;id:number;result?:unknown;error?:string})=>{if(message.ready){resolve();return;}const item=pending.get(message.id);if(item){pending.delete(message.id);if(message.error)item.reject(new Error(message.error));else item.resolve(message.result);}});
  worker!.on('error',error=>{reject(error);for(const item of pending.values())item.reject(error);pending.clear();});
  worker!.on('exit',code=>{const error=new Error(`本地存储进程已退出 (${code})`);reject(error);for(const item of pending.values())item.reject(error);pending.clear();worker=undefined;});
 });}catch(error){await worker?.terminate();worker=undefined;throw error;}
}
export function local<T=unknown>(operation:string,input:Record<string,unknown>={}):Promise<T>{
 if(!worker)return Promise.reject(new Error('本地空间尚未打开'));
 return new Promise<T>((resolve,reject)=>{const id=++sequence;pending.set(id,{resolve:value=>resolve(value as T),reject});worker!.postMessage({id,operation,input});});
}
export async function closeLocal(){if(worker){await local('close');await worker.terminate();worker=undefined;}}
