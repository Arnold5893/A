import {parentPort,workerData} from 'node:worker_threads';
import {readFile,writeFile,rename,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import type {Operation} from '../../../../../packages/contracts/index.js';
import {LocalWorkspace} from './workspace.js';
const root=String(workerData.directory);await mkdir(root,{recursive:true});
let directory=join(root,'space');try{directory=String(JSON.parse(await readFile(join(root,'active-space.json'),'utf8')).directory);}catch{/* first launch */}
let workspace=new LocalWorkspace(directory);await workspace.open();
let queue:Promise<unknown>=Promise.resolve();
const enqueue=<T>(fn:()=>Promise<T>)=>{const next=queue.catch(()=>{}).then(fn);queue=next;return next;};
const autoBackup=()=>enqueue(()=>workspace.createBackup()).catch(()=>{});
const timer=setInterval(()=>void autoBackup(),Number(workerData.backupIntervalMs)||30*60*1000);timer.unref();
parentPort!.on('message',(message:{id:number;operation:string;input:Record<string,unknown>})=>{
 void enqueue(async()=>{
  const input=message.input??{};
  switch(message.operation){
   case'user':return workspace.user();
   case'request':return workspace.request(input.operation as Operation,input.input as Record<string,unknown>);
   case'draft.read':return workspace.draft(String(input.id));
   case'draft.write':return workspace.draft(String(input.id),input.value);
   case'draft.clear':return workspace.clearDraft(String(input.id));
   case'status':return workspace.status();
   case'backup':return workspace.createBackup(true);
   case'backup.directory':return workspace.chooseBackupDirectory(String(input.path));
   case'export':return workspace.exportJSON();
   case'export.backup':return workspace.exportBackup(String(input.path));
   case'projection':return workspace.projection();
   case'revision':return workspace.sharingRevision();
   case'meta.get':return workspace.meta(String(input.key));
   case'meta.set':workspace.setMeta(String(input.key),String(input.value));return;
   case'restore':{
    if(input.replace){await workspace.restore(String(input.path));return workspace.status();}
    await workspace.createBackup(true);
    const next=new LocalWorkspace(join(root,'spaces',randomUUID()));
    try{await next.open();await next.restore(String(input.path));const pointer=join(root,'active-space.json');await writeFile(pointer+'.tmp',JSON.stringify({directory:next.directory}));await rename(pointer+'.tmp',pointer);}catch(e){await next.close();throw e;}
    await workspace.close();workspace=next;return workspace.status();
   }
   case'close':clearInterval(timer);await workspace.close();return;
   default:throw new Error('未知本地操作');
  }
 }).then(result=>parentPort!.postMessage({id:message.id,result}),error=>parentPort!.postMessage({id:message.id,error:error instanceof Error?error.message:String(error)}));
});
parentPort!.postMessage({ready:true});void autoBackup();
