import { test, expect} from '@playwright/test';
import {launchApp} from './launch';
import { openLocalWorkspace } from './auth';
import { resolve } from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { zipSync, strToU8 } from 'fflate';
import { randomUUID } from 'node:crypto';
test('Electron 本地界面：免账号 → 今天 → 日历 → 总记录 → 本地评论 → 导入与重启',async()=>{
 const nonce=randomUUID();const userData=resolve(`.local/e2e-${nonce}`);await mkdir(userData,{recursive:true});await Promise.all([userData].map(dir=>writeFile(resolve(dir,'config.json'),JSON.stringify({serverUrl:'http://localhost:3101'}))));
 const launch=(path:string)=>launchApp({userData:path,timeout:30000});
 let ownerClosed=false;const owner=await launch(userData);const page=await owner.firstWindow();const failures:string[]=[];page.on('pageerror',e=>failures.push(e.message));

 try{
  await openLocalWorkspace(page);await expect(page.getByLabel('文档标题',{exact:true})).toBeVisible();await expect(page.locator('.cm-plan-line').first()).toBeVisible();
  const dailyTaskCount=()=>page.evaluate(async()=>{const boot=await window.aDesktop!.request<{data:import('../../packages/contracts/index.js').BootstrapDTO}>('bootstrap');const id=boot.data.nodes.find(node=>node.planDate)!.id;const doc=await window.aDesktop!.request<{data:import('../../packages/contracts/index.js').DocumentDTO}>('document',{id});return doc.data.tasks.length;});
  await page.locator('.cm-plan-line').first().click();await page.keyboard.press('End');await page.keyboard.press('Enter');await page.keyboard.type('完成第一项计划');await page.keyboard.press('Control+s');await expect.poll(dailyTaskCount).toBe(4);
  const newPlanLine=page.locator('.cm-plan-line').filter({hasText:'完成第一项计划'});await expect(newPlanLine).toBeVisible();const newCheckbox=newPlanLine.locator('.cm-md-checkbox');await newCheckbox.click();await expect(newCheckbox).toBeChecked();
  await mkdir('.local/notes/screenshots',{recursive:true});await page.screenshot({path:'.local/notes/screenshots/today.png'});
  await page.locator('.file-tree .tree-label').filter({hasText:'每日计划'}).first().click({button:'right'});await expect(page.getByRole('button',{name:/连接日历|连接总记录/})).toHaveCount(0);await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'日历',exact:true}).first().click();await page.screenshot({path:'.local/notes/screenshots/calendar.png'});await page.getByRole('button',{name:'日',exact:true}).click();await expect(page.getByText('完成第一项计划',{exact:true}).filter({visible:true}).first()).toBeVisible();
  await page.getByRole('button',{name:'总记录',exact:true}).first().click();await expect(page.getByRole('table')).toBeVisible();await page.screenshot({path:'.local/notes/screenshots/records.png'});
  const record=(await page.evaluate(()=>window.aDesktop!.request<{data:{id:string}[]}>('records',{limit:200}))).data[0];
  await page.evaluate(async id=>{await window.aDesktop!.request('comment',{id,body:'本地评论不依赖账号',clientMutationId:crypto.randomUUID()});},record.id);
  expect((await page.evaluate(async id=>window.aDesktop!.request<{data:{body:string}[]}>('comments',{id}),record.id)).data.some(c=>c.body==='本地评论不依赖账号')).toBe(true);
  const fixtureDir=resolve('.local/import-fixtures');await mkdir(fixtureDir,{recursive:true});
  const md=resolve(fixtureDir,'中文笔记.md'),txt=resolve(fixtureDir,'纯文本.txt'),docx=resolve(fixtureDir,'Word示例.docx');
  await writeFile(md,'# 导入的中文标题\n\n- [x] 普通勾选\n\n**粗体内容**');await writeFile(txt,'纯文本内容\n# 不推断标题');
  await writeFile(docx,zipSync({'[Content_Types].xml':strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),'word/document.xml':strToU8('<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Word 中文正文</w:t></w:r></w:p></w:body></w:document>')}));
  await owner.evaluate(({dialog},paths)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:paths});},[md,txt,docx]);
  await page.locator('.file-tree .tree-label').filter({hasText:/^文档$/}).first().click({button:'right'});await page.getByRole('button',{name:'打开文件夹总览',exact:true}).click();
  await page.getByRole('button',{name:'新建',exact:true}).click();await page.getByRole('button',{name:'导入文件',exact:true}).click();await page.getByRole('button',{name:'选择本地文件',exact:true}).click();await page.getByRole('button',{name:'开始导入',exact:true}).click();
  await expect.poll(async()=>page.evaluate(async()=>{const results=await window.aDesktop!.imports.status();return results.filter(r=>r.documentId).length;}),{timeout:20000}).toBe(3);
  await page.screenshot({path:'.local/notes/screenshots/imports.png'});
  await page.getByRole('dialog').getByRole('button',{name:'打开',exact:true}).first().click();await expect(page.getByLabel('文档正文')).toContainText('导入的中文标题');
  const boundaries=await page.evaluate(()=>({node:typeof (window as unknown as {require?:unknown}).require,api:typeof window.aDesktop,token:localStorage.getItem('bearer_token')}));expect(boundaries).toEqual({node:'undefined',api:'object',token:null});
  await page.getByLabel('文档正文').press('End');await page.getByLabel('文档正文').press('Enter');await page.getByLabel('文档正文').pressSequentially('保存后重启验证');
  await expect(page.getByText('已保存',{exact:true})).toBeVisible();
  await owner.close();ownerClosed=true;const restarted=await launch(userData);try{const restored=await restarted.firstWindow();await expect(restored.getByRole('button',{name:'Today',exact:true})).toBeVisible();await restored.keyboard.press('Control+k');await restored.getByRole('button',{name:'中文笔记',exact:true}).click();await expect(restored.getByLabel('文档正文')).toContainText('保存后重启验证');await restored.getByRole('button',{name:'Today',exact:true}).click();await expect(restored.locator('.cm-plan-line .cm-md-checkbox')).toHaveCount(4);const deleteLine=restored.locator('.cm-plan-line').filter({hasText:'完成第一项计划'});await expect(deleteLine).toBeVisible();await deleteLine.click({button:'right'});await restored.getByRole('menuitem',{name:'删除事项',exact:true}).click();await expect(restored.locator('.cm-plan-line .cm-md-checkbox')).toHaveCount(3);}finally{await restarted.close();}
  expect(failures).toEqual([]);
 }finally{if(!ownerClosed)await owner.close();}
});
