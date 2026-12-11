import {today} from '../../packages/date/index.js';
import { test, expect, _electron as electron } from '@playwright/test';
import { openLocalWorkspace } from './auth';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { cpus, totalmem, platform, release } from 'node:os';
test('1000 文档 / 10000 事项 / 50000 分段的真实桌面分页样本',async()=>{
 test.setTimeout(120000);
 const userData=resolve(`.local/performance-${randomUUID()}`);await mkdir(userData,{recursive:true});
 const {LocalWorkspace}=await import('../../apps/desktop/src/main/local/workspace.js');const workspace=new LocalWorkspace(resolve(userData,'local/space'));await workspace.open();
 const user=await workspace.user();const boot=await workspace.request('bootstrap') as {data:{nodes:{id:string;title:string}[]}};const folder=boot.data.nodes.find(n=>n.title==='文档')!.id;const db=workspace.client;
 const nodeIds=Array.from({length:1000},()=>randomUUID());await db.node.createMany({data:nodeIds.map((id,i)=>({id,ownerId:user.id,parentId:folder,kind:'document',title:`文档 ${i}`,position:i}))});await db.document.createMany({data:nodeIds.map(nodeId=>({nodeId,content:{type:'doc',content:[{type:'paragraph'}]}}))});
 const taskIds=Array.from({length:10000},()=>randomUUID());for(let i=0;i<taskIds.length;i+=1000)await db.task.createMany({data:taskIds.slice(i,i+1000).map((id,j)=>({id,ownerId:user.id,title:`事项 ${i+j}`,recordDate:today('Asia/Shanghai'),directRecords:true,completed:j%2===0}))});
 for(let i=0;i<taskIds.length;i+=500)await db.timeEntry.createMany({data:taskIds.slice(i,i+500).flatMap(taskId=>Array.from({length:5},()=>({ownerId:user.id,taskId,durationSeconds:300,note:'性能样本'})))});
 const apiStart=performance.now();const payload=await workspace.request('records',{limit:100}) as {data:unknown[];meta:{totalCount:number}};const firstPageMs=performance.now()-apiStart;expect(payload.data).toHaveLength(100);expect(payload.meta.totalCount).toBe(10000);await workspace.close();
 const launchStart=performance.now();const app=await electron.launch({...(process.env.A_TEST_EXECUTABLE?{executablePath:resolve(process.env.A_TEST_EXECUTABLE),args:[]}:{args:[resolve('apps/desktop')]}),env:{...process.env,A_USER_DATA:userData}});
 try{const page=await app.firstWindow();await openLocalWorkspace(page);const coldStartMs=performance.now()-launchStart;
await expect(page.getByLabel('文档标题')).toBeVisible();
 const renderStart=performance.now();await page.getByRole('button',{name:'总记录',exact:true}).click();await expect(page.locator('.record-table tbody tr')).toHaveCount(100,{timeout:20000});const recordRenderMs=performance.now()-renderStart;
 const editStart=performance.now();const first=page.locator('.title-cell textarea, .title-cell input').first();await first.fill('编辑响应样本');await first.press('Tab');await expect(page.locator('.title-cell textarea, .title-cell input').first()).toHaveValue('编辑响应样本');const editMs=performance.now()-editStart;
 const memory=await app.evaluate(({app})=>app.getAppMetrics().map(p=>({type:p.type,workingSetKiB:p.memory.workingSetSize,privateKiB:p.memory.privateBytes??null})));
 await mkdir('docs',{recursive:true});await writeFile('.local/notes/project-archive/PERFORMANCE.json',JSON.stringify({measuredAt:new Date().toISOString(),machine:{os:`${platform()} ${release()}`,cpu:cpus()[0]?.model,ramGiB:Math.round(totalmem()/1024**3)},dataset:{documents:1000,tasks:10000,timeEntries:50000},executable:process.env.A_TEST_EXECUTABLE?'packaged':'development',coldStartMs,firstPageMs,recordRenderMs,editMs,memory,note:'编辑响应包含自动化驱动耗时；内存为此时采样，非长期稳定值。'},null,2));
 await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1366,768));await page.screenshot({path:'.local/notes/screenshots/records-1366.png'});
 }finally{await app.close();}
});
