import { test, expect, _electron as electron } from '@playwright/test';
import { openEmailLogin } from './auth';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { hostname, cpus, totalmem, platform, release } from 'node:os';
test('1000 文档 / 10000 事项 / 50000 分段的真实桌面分页样本',async()=>{
 test.setTimeout(120000);
 process.env.DATABASE_URL='postgresql://daylight:daylight_local@localhost:5432/daylight_test';
 const email=`perf-${randomUUID()}@example.com`,password='Performance-password-123';
 const response=await fetch('http://localhost:3101/api/auth/sign-up/email',{method:'POST',headers:{'Content-Type':'application/json',Origin:'http://localhost:3101'},body:JSON.stringify({email,password,name:'性能验收',timezone:'Asia/Shanghai'})});expect(response.ok).toBe(true);const token=response.headers.get('set-auth-token')!;const user=(await response.json()).user as{id:string};
 const boot=await fetch('http://localhost:3101/api/v1/bootstrap',{headers:{Authorization:`Bearer ${token}`}});expect(boot.ok).toBe(true);const initialized=(await boot.json()).data as{nodes:{id:string;title:string}[]};const folder=initialized.nodes.find(n=>n.title==='文档')!.id;
 const {db}=await import('../../apps/api/src/db/index.js');
 const nodeIds=Array.from({length:1000},()=>randomUUID());await db.node.createMany({data:nodeIds.map((id,i)=>({id,ownerId:user.id,parentId:folder,kind:'document',title:`文档 ${i}`,position:i}))});await db.document.createMany({data:nodeIds.map(nodeId=>({nodeId,content:{type:'doc',content:[{type:'paragraph'}]}}))});
 const taskIds=Array.from({length:10000},()=>randomUUID());for(let i=0;i<taskIds.length;i+=1000)await db.task.createMany({data:taskIds.slice(i,i+1000).map((id,j)=>({id,ownerId:user.id,title:`事项 ${i+j}`,recordDate:'2026-11-28',directRecords:true,completed:j%2===0}))});
 for(let i=0;i<taskIds.length;i+=500)await db.timeEntry.createMany({data:taskIds.slice(i,i+500).flatMap(taskId=>Array.from({length:5},()=>({ownerId:user.id,taskId,durationSeconds:300,note:'性能样本'})))});
 const apiStart=performance.now();const records=await fetch('http://localhost:3101/api/v1/records?limit=100',{headers:{Authorization:`Bearer ${token}`}});const payload=await records.json();const firstPageMs=performance.now()-apiStart;expect(payload.data).toHaveLength(100);expect(payload.meta.totalCount).toBe(10000);
 const userData=resolve(`.local/performance-${randomUUID()}`);await mkdir(userData,{recursive:true});await writeFile(resolve(userData,'config.json'),JSON.stringify({serverUrl:'http://localhost:3101'}));
 const launchStart=performance.now();const app=await electron.launch({...(process.env.A_TEST_EXECUTABLE?{executablePath:resolve(process.env.A_TEST_EXECUTABLE),args:[]}:{args:[resolve('apps/desktop')]}),env:{...process.env,A_USER_DATA:userData}});
 try{const page=await app.firstWindow();await openEmailLogin(page);const coldStartMs=performance.now()-launchStart;
 await page.getByLabel('邮箱',{exact:true}).fill(email);await page.getByLabel('密码',{exact:true}).fill(password);await page.getByRole('button',{name:'登录',exact:true}).click();await expect(page.getByLabel('文档标题')).toBeVisible();
 const renderStart=performance.now();await page.getByRole('button',{name:'总记录',exact:true}).click();await expect(page.locator('.record-table tbody tr')).toHaveCount(100,{timeout:20000});const recordRenderMs=performance.now()-renderStart;
 const editStart=performance.now();const first=page.locator('.title-cell input').first();await first.fill('编辑响应样本');await first.press('Tab');await expect(page.locator('.title-cell input').first()).toHaveValue('编辑响应样本');const editMs=performance.now()-editStart;
 const memory=await app.evaluate(({app})=>app.getAppMetrics().map(p=>({type:p.type,workingSetKiB:p.memory.workingSetSize,privateKiB:p.memory.privateBytes??null})));
 await mkdir('docs',{recursive:true});await writeFile('docs/PERFORMANCE.json',JSON.stringify({measuredAt:new Date().toISOString(),machine:{hostname:hostname(),os:`${platform()} ${release()}`,cpu:cpus()[0]?.model,ramGiB:Math.round(totalmem()/1024**3)},dataset:{documents:1000,tasks:10000,timeEntries:50000},executable:process.env.A_TEST_EXECUTABLE?'packaged':'development',coldStartMs,firstPageMs,recordRenderMs,editMs,memory,note:'编辑响应包含自动化驱动耗时；内存为此时采样，非长期稳定值。'},null,2));
 await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1366,768));await page.screenshot({path:'docs/screenshots/records-1366.png'});
 }finally{await app.close();await db.$disconnect();}
});
