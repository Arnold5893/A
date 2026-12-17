import {test,expect} from '@playwright/test';
import {launchApp} from './launch';
import {randomUUID} from 'node:crypto';import {mkdir} from 'node:fs/promises';import {resolve} from 'node:path';
import type {TaskDTO} from '../../packages/contracts/index.js';import {openLocalWorkspace} from './auth';

test('计划与实际用时用折叠卡片选口径，保存后整体替换',async()=>{
 const dir=resolve('.local/detail-editor-'+randomUUID());await mkdir(dir,{recursive:true});const app=await launchApp({userData:dir});
 try{
  const page=await app.firstWindow();await openLocalWorkspace(page);
  const id=await page.evaluate(async()=>{const task=(await window.aDesktop!.request<{data:TaskDTO}>('createTask',{title:'详情编辑验收',recordDate:'2026-12-10',directRecords:true})).data;await window.aDesktop!.request('savePreference',{contextKey:'records',dateFilter:{mode:'all',unit:'week',count:1}});return task.id;});
  const saved=()=>page.evaluate(async id=>(await window.aDesktop!.request<{data:TaskDTO}>('task',{id})).data,id);
  await page.getByRole('button',{name:'总记录',exact:true}).first().click();const row=page.locator(`[data-record-row="${id}"]`);await row.hover();await row.getByRole('button',{name:'打开事项详情',exact:true}).click();const detail=page.getByRole('dialog',{name:'事项详情',exact:true});

  // 计划：折叠时只显示「添加计划」，展开后可切到起止时间。记录有日期，所以只填时分。
  const planTrigger=detail.getByRole('button',{name:'编辑计划时长',exact:true});
  await expect(planTrigger).toContainText('添加计划');await planTrigger.click();
  const plan=page.getByRole('dialog',{name:'计划时长设置',exact:true});await expect(plan).toBeVisible();
  await plan.getByRole('tab',{name:'起止时间',exact:true}).click();
  const planStart=plan.getByLabel('计划开始',{exact:true}),planEnd=plan.getByLabel('计划结束',{exact:true});
  await expect(planStart).toHaveAttribute('placeholder','HH:mm');
  await planStart.fill('23:00');await planStart.press('Tab');await planEnd.fill('23:00');await planEnd.press('Tab');
  await plan.getByRole('button',{name:'保存',exact:true}).click();await expect(plan.locator('.time-field-error')).toContainText('结束时间应晚于开始时间');expect((await saved()).scheduledStart).toBeNull();
  await planEnd.fill('01:00');await planEnd.press('Tab');await expect(plan.locator('.time-field-hint')).toContainText('次日 01:00');
  await plan.getByRole('button',{name:'保存',exact:true}).click();await expect(plan).toHaveCount(0);
  await expect.poll(async()=>(await saved()).scheduledStart).toBe('2026-12-10T15:00:00.000Z');await expect.poll(async()=>(await saved()).scheduledEnd).toBe('2026-12-10T17:00:00.000Z');
  await expect(planTrigger).toContainText('23:00 — 次日 01:00');

  // 改选「时长」：写入分钟数并清掉起止时间，两种口径不共存。
  await planTrigger.click();const planCard=page.getByRole('dialog',{name:'计划时长设置',exact:true});await planCard.getByRole('tab',{name:'时长',exact:true}).click();
  await planCard.getByLabel('计划时长分钟',{exact:true}).fill('45');await planCard.getByRole('button',{name:'保存',exact:true}).click();await expect(planCard).toHaveCount(0);
  await expect.poll(async()=>(await saved()).estimatedMinutes).toBe(45);expect((await saved()).scheduledStart).toBeNull();await expect(planTrigger).toHaveText(/45 分钟/);

  // 实际用时同一套交互：先按时长写 15 分钟，再改成起止时间，合计是替换而不是累加。
  const actualTrigger=detail.getByRole('button',{name:'编辑实际用时',exact:true});await expect(actualTrigger).toContainText('添加用时');await actualTrigger.click();
  const actual=page.getByRole('dialog',{name:'实际用时设置',exact:true});await actual.getByLabel('实际用时分钟',{exact:true}).fill('15');await actual.getByRole('button',{name:'保存',exact:true}).click();
  await expect.poll(async()=>(await saved()).actualSeconds).toBe(900);await expect(actualTrigger).toHaveText(/15 分钟/);
  await actualTrigger.click();const actualCard=page.getByRole('dialog',{name:'实际用时设置',exact:true});await actualCard.getByRole('tab',{name:'起止时间',exact:true}).click();
  const actualStart=actualCard.getByLabel('实际开始',{exact:true}),actualEnd=actualCard.getByLabel('实际结束',{exact:true});
  await expect(actualStart).toHaveAttribute('placeholder','HH:mm');
  await actualStart.fill('09:00');await actualStart.press('Tab');await actualEnd.fill('10:00');await actualEnd.press('Tab');
  expect((await saved()).timeEntryCount).toBe(1);await actualCard.getByRole('button',{name:'保存',exact:true}).click();
  await expect.poll(async()=>(await saved()).actualSeconds).toBe(3600);await expect.poll(async()=>(await saved()).timeEntryCount).toBe(1);
  await expect(actualTrigger).toContainText('09:00 — 10:00');

  // 无法识别的文字不允许保存；清除后回到「添加用时」。
  await actualTrigger.click();const clearCard=page.getByRole('dialog',{name:'实际用时设置',exact:true});await clearCard.getByRole('tab',{name:'时长',exact:true}).click();
  await clearCard.getByLabel('实际用时分钟',{exact:true}).fill('约半小时');await expect(clearCard.getByRole('button',{name:'保存',exact:true})).toBeDisabled();
  await clearCard.getByRole('button',{name:'清除',exact:true}).click();
  await expect.poll(async()=>(await saved()).actualSeconds).toBe(0);await expect.poll(async()=>(await saved()).timeEntryCount).toBe(0);await expect(actualTrigger).toContainText('添加用时');
  await page.screenshot({path:'.local/notes/screenshots/task-detail-redesigned.png'});
  await page.getByRole('button',{name:'关闭事项详情',exact:true}).click();await expect(detail).toHaveCount(0);
 }finally{await app.close();}
});
