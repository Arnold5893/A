import { _electron as electron, expect } from '@playwright/test';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { readFile, mkdir } from 'node:fs/promises';
const dir=resolve('.local/export-check-'+randomUUID());await mkdir(dir,{recursive:true});
const app=await electron.launch({args:[resolve('apps/desktop')],env:{...process.env,A_USER_DATA:resolve(dir,'profile')}});
try{
 const page=await app.firstWindow();
 await expect(page.getByRole('button',{name:'Today',exact:true})).toBeVisible({timeout:30000});
 await page.evaluate(async()=>{
  const call=async(operation,input)=>(await window.aDesktop.request(operation,input)).data;
  const document=await call('createNode',{kind:'document',title:'导出验收',useFolderTemplate:false});
  const groupId=crypto.randomUUID();
  const paragraph=text=>({type:'paragraph',content:[{type:'text',text}]});
  const content={type:'doc',content:[{type:'heading',attrs:{level:2},content:[{type:'text',text:'导出标题'}]},{type:'columns',attrs:{nodeId:crypto.randomUUID()},content:[{type:'column',attrs:{width:6,nodeId:crypto.randomUUID()},content:[paragraph('左栏正文')]},{type:'column',attrs:{width:6,nodeId:crypto.randomUUID()},content:[{type:'table',content:[{type:'tableRow',content:[{type:'tableCell',content:[paragraph('表格内容')]}]}]}]}]},{type:'recordGroup',attrs:{groupId,nodeId:crypto.randomUUID()}},{type:'calendarView',attrs:{nodeId:crypto.randomUUID(),viewKey:crypto.randomUUID()}},{type:'paragraph'}]};
  await call('saveDocument',{id:document.id,content,schemaVersion:1,expectedVersion:1,clientMutationId:crypto.randomUUID()});
  const saved=await call('document',{id:document.id});
  await call('createTask',{title:'导出的真实事项',documentId:document.id,groupId,expectedDocumentVersion:saved.version,directCalendar:true,directRecords:true});
 });
 await page.reload();await expect(page.getByRole('button',{name:'Today',exact:true})).toBeVisible();await page.keyboard.press('Control+k');await page.getByRole('button',{name:'导出验收',exact:true}).click();
 const md=resolve(dir,'document.md'),csv=resolve(dir,'records.csv');
 await app.evaluate(({dialog},path)=>{dialog.showSaveDialog=async()=>({canceled:false,filePath:path});},md);
 await page.getByRole('button',{name:'文档菜单',exact:true}).click();await page.getByRole('button',{name:'导出 Markdown',exact:true}).click();
 await expect.poll(async()=>{try{return await readFile(md,'utf8')}catch{return ''}}).toContain('导出的真实事项');
 const text=await readFile(md,'utf8');
 for(const required of ['## 导出标题','左栏正文','表格内容','data-columns','安排开始'])if(!text.includes(required))throw new Error('Missing exported content: '+required);
 await app.evaluate(({dialog},path)=>{dialog.showSaveDialog=async()=>({canceled:false,filePath:path});},csv);
 await page.evaluate(()=>window.aDesktop.exportFile('csv'));
 const record=await readFile(csv,'utf8');if(!record.includes('导出的真实事项')||record.includes('"nodes"'))throw new Error('Records CSV was not real record data');
 console.log('PASS: native document export retains headings, tables, columns, task identities and embedded real calendar snapshot; CSV exports actual records');
}finally{await app.close()}
