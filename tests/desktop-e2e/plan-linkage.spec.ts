import {today,shiftDay} from '../../packages/date/index.js';
import { test, expect, _electron as electron } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { openLocalWorkspace } from './auth';
test('每日计划框、正文隔离、输入法与改期撤销',async()=>{

 const dir=resolve(`.local/plan-e2e-${randomUUID()}`);await mkdir(dir,{recursive:true});await writeFile(resolve(dir,'config.json'),JSON.stringify({serverUrl:'http://localhost:3101'}));
 const app=await electron.launch({args:[resolve('apps/desktop')],env:{...process.env,A_USER_DATA:dir}});
 try{
  const page=await app.firstWindow();await openLocalWorkspace(page);
  await expect(page.locator('.record-group')).toHaveCount(1);
  const before=await page.locator('.task-reference').count();await page.getByLabel('事项名称').last().press('Enter');const draft=page.locator('.task-reference textarea:focus');
  await draft.fill('中文候选');await draft.dispatchEvent('keydown',{key:'Enter',isComposing:true});await expect(page.locator('.task-reference')).toHaveCount(before+1);
  await draft.press('Shift+Enter');await draft.pressSequentially('第二行');await expect(draft).toHaveValue('中文候选\n第二行');await draft.press('Enter');
  await expect(page.locator('.task-reference')).toHaveCount(before+2);
  await expect(page.getByLabel('新事项标题').filter({visible:true}).last()).toBeVisible();
  await page.getByLabel('新事项标题').last().press('Enter');await expect(page.getByLabel('文档正文')).toBeFocused();
  await page.keyboard.type('正文待办不入记录');await page.keyboard.press('Control+s');await expect(page.getByText('已保存',{exact:true})).toBeVisible();
  const frame=page.locator('.record-group').first();await frame.click({button:'right',position:{x:8,y:8}});
  await expect(page.getByLabel('计划框边框颜色')).toHaveCount(0);await expect(page.getByLabel('边框 HEX')).toHaveCount(0);await page.keyboard.press('Escape');await expect(frame).toHaveCSS('border-top-color','rgb(222, 222, 222)');
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1366,768));await page.screenshot({path:'.local/notes/screenshots/plan-frame-1366.png'});
  const ids=await page.evaluate(async()=>{
   const boot=await window.aDesktop!.request<{data:import('../../packages/contracts/index.js').BootstrapDTO}>('bootstrap');const today=boot.data.nodes.find(n=>n.planDate&&n.kind==='document')!;
   const doc=(await window.aDesktop!.request<{data:import('../../packages/contracts/index.js').DocumentDTO}>('document',{id:today.id})).data;
   const task=doc.tasks.find(t=>t.title.startsWith('中文候选'))!;
   const moved=(await window.aDesktop!.request<{data:import('../../packages/contracts/index.js').TaskDTO}>('updateTask',{id:task.id,expectedVersion:task.version,recordDate:'2099-03-03'})).data;
   return {taskId:task.id,source:today.id,target:moved.dailyDocumentId,token:moved.undoToken};
  });expect(ids.target).toBeTruthy();
  await page.evaluate(async({token})=>{await window.aDesktop!.request('undoTaskMutation',{id:token});},ids);
  await page.reload();await expect(page.locator('.task-reference')).toHaveCount(before+1);
  await expect(page.getByLabel('新事项标题')).toHaveCount(0);
  const habitTitle=await page.getByLabel('事项名称').first().inputValue();
  await page.getByLabel('事项名称').first().fill('仅当天修改的习惯');await page.getByLabel('事项名称').first().press('Tab');
  await expect.poll(()=>page.evaluate(async()=>{const boot=(await window.aDesktop!.request<{data:import('../../packages/contracts/index.js').BootstrapDTO}>('bootstrap')).data;return boot.habits.map(h=>h.title);})).toContain(habitTitle);
  await page.getByRole('button',{name:'总记录',exact:true}).first().click();
  const row=page.locator(`.title-cell[data-task-id="${ids.taskId}"]`).locator('xpath=ancestor::tr');await expect(row).toBeVisible();
  const nextDate=shiftDay(today('Asia/Shanghai'),1);await row.locator('.date-trigger').click();await page.getByRole('button',{name:nextDate,exact:true}).click();
  await expect(page.getByText(`已移至 ${Number(nextDate.slice(5,7))} 月 ${Number(nextDate.slice(8,10))} 日`,{exact:true})).toBeVisible();await page.getByRole('button',{name:'撤销',exact:true}).click();
  await expect(row.locator('.date-trigger')).toContainText(/^20/);
  await page.getByRole('button',{name:'日历',exact:true}).first().click();await page.getByRole('button',{name:'日',exact:true}).click();await page.getByText('中文候选',{exact:false}).filter({visible:true}).first().click({timeout:7000});await expect(page.getByRole('dialog',{name:'事项详情'})).toBeVisible();
  await page.locator('.task-detail .date-trigger').first().click();await page.getByLabel('输入日期').fill('2099-05-05');await page.getByLabel('输入日期').press('Enter');await expect(page.getByText('已移至 5 月 5 日',{exact:true})).toBeVisible();await page.getByRole('button',{name:'撤销',exact:true}).click();await page.getByLabel('关闭事项详情').click();
  await page.getByRole('button',{name:'Today',exact:true}).click();await expect(page.locator('.task-reference')).toHaveCount(before+1);
  await page.getByLabel('文档正文').locator(':scope > p').last().click({button:'right'});await page.getByRole('menuitem',{name:'插入',exact:true}).hover();await page.getByRole('menuitem',{name:'计划框',exact:true}).click();await expect(page.locator('.record-group')).toHaveCount(2);
  await expect(page.locator('.plan-drag,[data-task-drag-handle]')).toHaveCount(0);
  await page.locator('.record-group').first().click({button:'right',position:{x:8,y:8}});await page.getByRole('button',{name:'转为普通清单',exact:true}).click();await expect(page.locator('.record-group')).toHaveCount(1);await expect(page.getByText('已保存',{exact:true})).toBeVisible();
  await page.getByLabel('文档正文').locator(':scope > p').last().click();await page.keyboard.press('Control+z');await expect(page.locator('.record-group')).toHaveCount(2);await expect(page.locator(`[data-task-id="${ids.taskId}"]`)).toBeVisible();
  await page.keyboard.press('Control+n');await expect(page.getByLabel('文档标题')).toHaveValue('未命名');
  await page.getByLabel('文档正文').click({button:'right'});await page.getByRole('menuitem',{name:'插入',exact:true}).hover();await expect(page.getByRole('menuitem',{name:'计划框',exact:true})).toHaveCount(0);await expect(page.getByRole('menuitem',{name:'转为计划框',exact:true})).toHaveCount(0);await page.keyboard.press('Escape');
  await page.getByLabel('文档正文').click();await page.keyboard.type('[ ] ');await page.keyboard.type('只是正文');await page.keyboard.press('Control+s');await expect(page.getByText('已保存',{exact:true})).toBeVisible();await expect(page.locator('.record-group')).toHaveCount(0);
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1920,1080));await page.screenshot({path:'.local/notes/screenshots/ordinary-markdown-1920.png'});
 }catch(error){const page=app.windows()[0];if(page&&!page.isClosed())await page.screenshot({path:'test-results/plan-failure.png'});throw error;}finally{await app.close();}
});
