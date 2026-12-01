import { _electron as electron, expect } from '@playwright/test';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
const profile=resolve('.local/deleted-group-'+randomUUID());
if(process.env.A_TEST_SERVER){await mkdir(profile,{recursive:true});await writeFile(resolve(profile,'config.json'),JSON.stringify({serverUrl:process.env.A_TEST_SERVER}));}
const app=await electron.launch({args:[resolve('apps/desktop')],env:{...process.env,A_USER_DATA:profile}});
try{
 const page=await app.firstWindow();await expect(page.getByLabel('事项名称')).toHaveCount(3,{timeout:30000});
 const request=(operation,input)=>page.evaluate(async({operation,input})=>(await window.aDesktop.request(operation,input)).data,{operation,input});
 const date=await page.locator('.today-date-control .date-trigger').innerText(),id=(await request('resolveToday',{date})).documentId;
 const doc=await request('document',{id});const content=structuredClone(doc.content);content.content.find(node=>node.type==='recordGroup').attrs.presentation='table';
 await request('saveDocument',{id,content,schemaVersion:1,expectedVersion:doc.version,clientMutationId:randomUUID()});await request('deleteTask',{id:doc.tasks[0].id});
 await page.reload();await expect(page.locator('.group-task-table tbody tr')).toHaveCount(2);await page.waitForTimeout(2200);await expect(page.getByText('部分事项暂时无法读取，请重试。',{exact:false})).toHaveCount(0);
 await page.getByRole('button',{name:'切换为待办列表',exact:true}).click();await expect(page.getByLabel('事项名称').filter({visible:true})).toHaveCount(2);
 await page.getByRole('button',{name:'切换为表格',exact:true}).click();await expect(page.locator('.group-task-table tbody tr')).toHaveCount(2);
 // Fault injection is confined to this test's Electron main process; real document/task data stays intact.
 await app.evaluate((_,taskId)=>{globalThis.groupReadFetch=globalThis.fetch;globalThis.fetch=(url,init)=>String(url).endsWith('/api/v1/tasks/'+taskId)?Promise.resolve(new Response(JSON.stringify({error:{code:'INTERNAL',message:'读取失败验证'}}),{status:500,headers:{'content-type':'application/json'}})):globalThis.groupReadFetch(url,init);},doc.tasks[1].id);
 await page.reload();await expect(page.getByText('部分事项暂时无法读取，请重试。',{exact:false})).toBeVisible();await expect(page.locator('.group-task-table tbody tr')).toHaveCount(2);
 await app.evaluate(()=>{globalThis.fetch=globalThis.groupReadFetch;delete globalThis.groupReadFetch;});await page.locator('.group-task-table').getByRole('button',{name:'重试',exact:true}).click();await expect(page.getByText('部分事项暂时无法读取，请重试。',{exact:false})).toHaveCount(0);await expect(page.locator('.group-task-table tbody tr')).toHaveCount(2);
 console.log('PASS: deleted/suppressed references do not generate read errors or reappear; list and table show the same two live tasks');
}finally{await app.close();}
