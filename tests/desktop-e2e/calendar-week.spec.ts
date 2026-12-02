import { test, expect, _electron as electron } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { openEmailLogin } from './auth';
test('周视图精简网格、紧凑全天事项与完成框',async()=>{
 const email=`delete-${randomUUID()}@example.com`,password='Delete-password-123';
 const registered=await fetch('http://localhost:3101/api/auth/sign-up/email',{method:'POST',headers:{'Content-Type':'application/json',Origin:'http://localhost:3101'},body:JSON.stringify({email,password,name:'删除验收',timezone:'Asia/Shanghai'})});expect(registered.ok).toBe(true);
 const dir=resolve(`.local/delete-e2e-${randomUUID()}`);await mkdir(dir,{recursive:true});await writeFile(resolve(dir,'config.json'),JSON.stringify({serverUrl:'http://localhost:3101'}));
 const app=await electron.launch({args:[resolve('apps/desktop')],env:{...process.env,A_USER_DATA:dir,...(process.env.A_TEST_RENDERER_URL?{ELECTRON_RENDERER_URL:process.env.A_TEST_RENDERER_URL}:{})}});
 try{
  const page=await app.firstWindow();await openEmailLogin(page);await page.getByLabel('邮箱',{exact:true}).fill(email);await page.getByLabel('密码',{exact:true}).fill(password);await page.getByRole('button',{name:'登录',exact:true}).click();await expect(page.getByLabel('事项名称').first()).toBeVisible();
  await page.clock.setFixedTime(new Date('2026-12-03T04:00:00Z'));
  const ids=await page.evaluate(async()=>{
   type Task=import('../../packages/contracts/index.js').TaskDTO;
   const api=async<T,>(op:import('../../packages/contracts/index.js').Operation,input:Record<string,unknown>)=>(await window.aDesktop!.request<{data:T}>(op,input)).data;
   const date='2026-12-03';await api('ensureDaily',{date});
   const allDay=await api<Task>('createTask',{title:'周视图无时间事项',recordDate:date,directCalendar:true,directRecords:true});
   const timed=await api<Task>('createTask',{title:'周视图有时间事项',recordDate:date,directCalendar:true,directRecords:true});
   await api('updateTask',{id:timed.id,expectedVersion:timed.version,scheduledStart:date+'T01:00:00Z',scheduledEnd:date+'T02:00:00Z'});
   return {allDay:allDay.id,timed:timed.id};
  });
  await page.getByRole('button',{name:'日历',exact:true}).first().click();const monthColor=await page.locator('.month-date.is-today').evaluate(el=>getComputedStyle(el).backgroundColor);await page.getByRole('button',{name:'周',exact:true}).click();
  await expect(page.locator('.calendar-time-day-number.is-today')).toHaveCSS('border-radius','50%');await expect(page.locator('.calendar-time-day-number.is-today')).toHaveCSS('background-color',monthColor);
  const card=page.locator('.a-calendar-event').filter({hasText:'周视图无时间事项'});await expect(card).toBeVisible();
  await page.screenshot({path:'test-results/week-grid.png'});
  await expect(card.getByRole('checkbox',{name:'完成 周视图无时间事项',exact:true})).toBeVisible();
  expect((await card.boundingBox())!.height).toBeLessThanOrEqual(28);await expect(card.locator('svg')).toHaveCount(0);
  await expect(card.locator('.calendar-time-task-title')).toHaveCSS('font-size','15px');
  const timed=page.locator('.calendar-timed-event').filter({hasText:'周视图有时间事项'});await timed.scrollIntoViewIfNeeded();
  const align=await timed.evaluate(el=>{const lane=document.querySelector('.calendar-time-day-lane[data-calendar-date="2026-12-03"]')!;const r=el.getBoundingClientRect(),input=el.querySelector('input')!.getBoundingClientRect();return {outer:r.left-lane.getBoundingClientRect().left,inner:input.left-r.left};});expect(align.outer).toBeGreaterThanOrEqual(-1);expect(align.outer).toBeLessThanOrEqual(4);expect(align.inner).toBeLessThanOrEqual(6);
  const check=card.getByRole('checkbox');await check.click();await expect(check).toBeChecked();await expect(page.locator('.task-detail')).toHaveCount(0);
  const completed=await page.evaluate(async id=>(await window.aDesktop!.request<{data:{completed:boolean}}>('task',{id})).data.completed,ids.allDay);expect(completed).toBe(true);
  await card.locator('.calendar-time-task-title').click();await expect(page.locator('.task-detail')).toBeVisible();await page.getByLabel('关闭事项详情',{exact:true}).click();
  await expect(page.locator('.calendar-slot-minor').first()).toHaveCSS('border-top-width','0px');
  expect(await page.locator('.calendar-slot-major').nth(1).evaluate(el=>parseFloat(getComputedStyle(el).borderTopWidth))).toBeGreaterThan(0);
  await page.reload();await page.getByRole('button',{name:'日历',exact:true}).first().click();await page.getByRole('button',{name:'周',exact:true}).click();await expect(card.getByRole('checkbox')).toBeChecked();
 }finally{await app.close();}
});
