import {test,expect,_electron as electron,type Page} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {openEmailLogin} from './auth';
import {shiftDay} from '../../packages/date/index.js';

async function fixture(){
 const email=`month-${randomUUID()}@example.com`,password='Calendar-password-123';
 const registration=await fetch('http://localhost:3101/api/auth/sign-up/email',{method:'POST',headers:{'Content-Type':'application/json',Origin:'http://localhost:3101'},body:JSON.stringify({email,password,name:'月历验收',timezone:'Asia/Shanghai'})});expect(registration.ok).toBe(true);
 const dir=resolve(`.local/calendar-modes-${randomUUID()}`);await mkdir(dir,{recursive:true});await writeFile(resolve(dir,'config.json'),JSON.stringify({serverUrl:'http://localhost:3101'}));
 const app=await electron.launch({args:[resolve('apps/desktop')],env:{...process.env,A_USER_DATA:dir}});const page=await app.firstWindow();
 await openEmailLogin(page);await page.getByLabel('邮箱',{exact:true}).fill(email);await page.getByLabel('密码',{exact:true}).fill(password);await page.getByRole('button',{name:'登录',exact:true}).click();await expect(page.getByLabel('事项名称').first()).toBeVisible();
 await page.clock.setFixedTime(new Date('2026-12-03T04:00:00Z'));
 const seed=await page.evaluate(async()=>{
  type Task=import('../../packages/contracts/index.js').TaskDTO;
  const api=async<T,>(operation:import('../../packages/contracts/index.js').Operation,input:Record<string,unknown>={})=>(await window.aDesktop!.request<{data:T}>(operation,input)).data;
  const date='2026-12-03';
  // The renderer clock is pinned; pin habit eligibility too instead of using the API server date.
  for(const habit of await api<{id:string}[]>('habits'))await api('updateHabit',{id:habit.id,activeFrom:date});
  const doc=await api<{documentId:string}>('ensureDaily',{date});
  const tasks:Task[]=[];
  for(let i=0;i<15;i++){
   let task=await api<Task>('createTask',{title:`月历事项 ${String(i).padStart(2,'0')}`,recordDate:date,directCalendar:true,directRecords:true});
   if(i<2)task=await api<Task>('updateTask',{id:task.id,expectedVersion:task.version,scheduledStart:`${date}T${i===0?'01':'03'}:00:00Z`,scheduledEnd:`${date}T${i===0?'02':'04'}:00:00Z`});
   tasks.push(task);
  }
  return{date,tasks,source:doc.documentId};
 });
 await page.getByRole('button',{name:'日历',exact:true}).first().click();await expect(page.locator('.compact-month')).toBeVisible();
 return{app,page,...seed};
}
async function choose(page:Page,mode:'preview'|'week'){
 await page.getByLabel('日历显示选项',{exact:true}).click();await page.getByRole('menuitemradio',{name:mode==='preview'?'当天浮层':'整周展开',exact:true}).click();const selected=page.getByRole('menuitemradio',{name:mode==='preview'?'当天浮层':'整周展开',exact:true});await expect(selected).toHaveClass(/selected/);await expect(selected).toHaveAttribute('aria-checked','true');const other=page.getByRole('menuitemradio',{name:mode==='preview'?'整周展开':'当天浮层',exact:true});await expect(other).not.toHaveClass(/selected/);expect(await selected.evaluate(el=>getComputedStyle(el).backgroundColor)).not.toBe(await other.evaluate(el=>getComputedStyle(el).backgroundColor));await page.keyboard.press('Escape');
 await expect(page.locator('.compact-month')).toHaveAttribute('data-month-display',mode);
}

test('紧凑预览、浮层固定/编辑/关闭与周日视图',async()=>{
 const f=await fixture();const {app,page,date,tasks}=f;
 try{
  const cell=page.locator(`.month-day[data-calendar-date="${date}"]`),items=cell.locator('.month-items');
  await expect.poll(()=>items.locator('.month-task').count()).toBeGreaterThanOrEqual(3);expect(await items.locator('.month-task').count()).toBeLessThanOrEqual(5);
  const first=items.locator('.month-task').first();await expect(first).toHaveAttribute('data-task-id',tasks[0].id);await expect(first).toHaveCSS('border-top-width','0px');
  const today=page.getByLabel('回到今天',{exact:true});await expect(today).not.toHaveClass(/button/);await expect(today.locator('kbd')).toHaveCount(0);await today.hover();await page.waitForTimeout(420);await expect(page.getByRole('tooltip')).toHaveCount(0);
  await expect(page.getByLabel('展开日历',{exact:true})).toHaveCount(0);
  const more=cell.locator('.month-more');await expect(more).toHaveText(/^＋\d+$/);
  await items.hover();
  const preview=page.locator('.calendar-day-preview');await expect(preview).toBeVisible();await preview.hover();await page.waitForTimeout(300);await expect(preview).toBeVisible();
  await expect(preview.locator('.month-task')).toHaveCount(18);await page.screenshot({path:'test-results/calendar-preview-mode.png'});await expect(preview.locator('.month-repeat')).toHaveCount(0);await expect(preview.locator('.month-habit-label')).toHaveCount(3);await expect(preview.locator('.month-habit-label').first()).toHaveText('习惯');
  expect(await preview.locator('.calendar-preview-list').evaluate(el=>el.scrollHeight>el.clientHeight)).toBe(true);
  const r=await preview.boundingBox();expect(r!.x).toBeGreaterThanOrEqual(0);expect(r!.y).toBeGreaterThanOrEqual(0);expect(r!.x+r!.width).toBeLessThanOrEqual(await page.evaluate(()=>innerWidth));
  await today.hover();await expect(preview).toHaveCount(0);
  await more.click();await expect(preview).toHaveAttribute('data-pinned','true');await today.hover();await page.waitForTimeout(350);await expect(preview).toBeVisible();
  const checkbox=preview.locator(`[data-task-id="${tasks[0].id}"]`).getByRole('checkbox');await checkbox.click();await expect(checkbox).toBeChecked();await expect(preview).toBeVisible();
  await preview.locator(`[data-task-id="${tasks[0].id}"] .month-task-title`).click();await expect(page.locator('.task-detail')).toBeVisible();await expect(preview).toHaveCount(1);
  await page.locator('.detail-title').fill('浮层当天编辑');await page.locator('.detail-title').press('Tab');await expect.poll(async()=>page.evaluate(async id=>(await window.aDesktop!.request<{data:{title:string}}>('task',{id})).data.title,tasks[0].id)).toBe('浮层当天编辑');
  await page.locator('.task-detail').getByLabel('关闭事项详情',{exact:true}).click();await expect(preview).toBeVisible();
  await preview.getByLabel('关闭当天清单',{exact:true}).hover();await page.waitForTimeout(420);await expect(page.getByRole('tooltip')).toHaveCount(0);
  await page.keyboard.press('Escape');await expect(preview).toHaveCount(0);
  await more.click();await page.locator('.topbar').click();await expect(preview).toHaveCount(0);
  const edge=page.locator('.month-day').last();await edge.locator('.month-date').click();await expect(preview).toHaveCount(1);const edgeBox=await preview.boundingBox();expect(edgeBox!.x).toBeGreaterThanOrEqual(0);expect(edgeBox!.y+edgeBox!.height).toBeLessThanOrEqual(await page.evaluate(()=>innerHeight));await page.keyboard.press('Escape');
  await page.getByLabel('回到今天',{exact:true}).click();
  await page.getByRole('button',{name:'周',exact:true}).click();await expect(page.locator('.compact-month')).toHaveCount(0);await expect(page.locator('.calendar-grid')).toContainText('浮层当天编辑');
  await page.getByRole('button',{name:'日',exact:true}).click();await expect(page.locator('.calendar-grid')).toContainText('浮层当天编辑');
  await page.getByRole('button',{name:'月',exact:true}).click();await expect(page.locator('.compact-month')).toBeVisible();
 }finally{await app.close();}
});

test('整周展开切换、滚动、Esc、模式持久化与拖拽改期',async()=>{
 const {app,page,date,tasks,source}=await fixture();
 try{
  await choose(page,'week');const cell=page.locator(`.month-day[data-calendar-date="${date}"]`);await cell.getByRole('button',{name:`查看 ${date}`,exact:true}).click();
  const expanded=page.locator('.month-week.is-expanded');await expect(expanded).toHaveCount(1);await expect(cell.locator('.month-task')).toHaveCount(18);await page.screenshot({path:'test-results/calendar-week-mode.png'});
  const heights=await expanded.locator('.month-day').evaluateAll(els=>els.map(el=>el.getBoundingClientRect().height));expect(new Set(heights).size).toBe(1);expect(heights[0]).toBeGreaterThanOrEqual(270);
  expect(await cell.locator('.month-items').evaluate(el=>el.scrollHeight>el.clientHeight)).toBe(true);
  await cell.locator('.month-task-title').first().hover();await page.waitForTimeout(420);await expect(page.locator('.calendar-day-preview')).toHaveCount(0);await expect(page.getByRole('tooltip')).toHaveCount(0);
  const otherDate=await page.locator('.month-week:not(.is-expanded)').last().locator('.month-day').first().getAttribute('data-calendar-date');const other=page.locator(`.month-day[data-calendar-date="${otherDate}"]`);await other.locator('.month-date').click();await expect(expanded).toHaveCount(1);await expect(other).toHaveAttribute('aria-selected','true');
  await other.locator('.month-date').click();await expect(expanded).toHaveCount(0);await cell.locator('.month-date').click();await page.keyboard.press('Escape');await expect(expanded).toHaveCount(0);
  await cell.locator('.month-date').click();const before=await expanded.getAttribute('style');
  const targetDate=shiftDay(date,1),target=page.locator(`.month-day[data-calendar-date="${targetDate}"]`);
  await cell.locator(`[data-task-id="${tasks[0].id}"]`).dragTo(target.locator('.month-date-header'));
  await expect(expanded).toHaveAttribute('style',before!);await expect.poll(async()=>page.evaluate(async id=>(await window.aDesktop!.request<{data:{recordDate:string}}>('task',{id})).data.recordDate,tasks[0].id)).toBe(targetDate);
  const moved=await page.evaluate(async id=>(await window.aDesktop!.request<{data:import('../../packages/contracts/index.js').TaskDTO}>('task',{id})).data,tasks[0].id);expect(moved.id).toBe(tasks[0].id);expect(moved.scheduledStart?.slice(11,16)).toBe('01:00');expect(moved.dailyDocumentId).not.toBe(source);
  const linked=await page.evaluate(async({id,source,target})=>{
   const doc=async(documentId:string)=>(await window.aDesktop!.request<{data:{tasks:{id:string}[]}}>('document',{id:documentId})).data;
   const original=await doc(source),destination=await doc(target);
   const records=(await window.aDesktop!.request<{data:{id:string;recordDate:string}[]}>('records',{q:'月历事项 00',limit:200})).data;
   return{old:original.tasks.some(task=>task.id===id),next:destination.tasks.some(task=>task.id===id),records:records.find(task=>task.id===id)};
  },{id:moved.id,source,target:moved.dailyDocumentId!});expect(linked.old).toBe(false);expect(linked.next).toBe(true);expect(linked.records?.recordDate).toBe(targetDate);

  await page.getByRole('button',{name:'撤销',exact:true}).click();await expect.poll(async()=>page.evaluate(async id=>(await window.aDesktop!.request<{data:{recordDate:string}}>('task',{id})).data.recordDate,tasks[0].id)).toBe(date);
  await page.reload();await page.getByRole('button',{name:'日历',exact:true}).first().click();await expect(page.locator('.compact-month')).toHaveAttribute('data-month-display','week');
  await choose(page,'preview');await page.locator(`.month-day[data-calendar-date="${date}"] .month-more`).click();await expect(page.locator('.calendar-day-preview')).toBeVisible();
  await page.locator('.calendar-day-preview').locator(`[data-task-id="${tasks[0].id}"]`).dragTo(page.locator(`.month-day[data-calendar-date="${targetDate}"] .month-date-header`));await expect(page.locator('.calendar-day-preview')).toHaveCount(0);
  await expect.poll(async()=>page.evaluate(async id=>(await window.aDesktop!.request<{data:{recordDate:string}}>('task',{id})).data.recordDate,tasks[0].id)).toBe(targetDate);
 }finally{await app.close();}
});


test('事项使用加大字号，具体时间开关适用于两种模式并持久化',async()=>{
 const {app,page,date,tasks}=await fixture();
 try{
  const cell=page.locator(`.month-day[data-calendar-date="${date}"]`);await expect(cell.locator('.month-task-title').first()).toBeVisible();
  await expect(cell.locator('.month-task-title').first()).toHaveCSS('font-size','15px');await expect(cell.locator('time').first()).toHaveCSS('font-size','12px');
  await expect(cell.locator('time').first()).toHaveText('09:00–10:00');expect(await cell.locator('.month-task').count()).toBeGreaterThanOrEqual(3);
  const before=await cell.locator('.month-task').evaluateAll(els=>els.map(el=>el.getAttribute('data-task-id')));
  const toggle=async(checked:boolean)=>{await page.getByLabel('日历显示选项',{exact:true}).click();const option=page.getByRole('checkbox',{name:'显示具体时间',exact:true});if(await option.isChecked()!==checked)await option.click();if(checked)await expect(option).toBeChecked();else await expect(option).not.toBeChecked();await page.keyboard.press('Escape');};
  await toggle(false);await expect(cell.locator('time')).toHaveCount(0);expect(await cell.locator('.month-task').evaluateAll(els=>els.map(el=>el.getAttribute('data-task-id')))).toEqual(before);
  await cell.locator('.month-more').click();await expect(page.locator('.calendar-day-preview time')).toHaveCount(0);await expect(page.locator('.calendar-day-preview .month-task-title').first()).toHaveCSS('font-size','15px');await page.keyboard.press('Escape');
  await choose(page,'week');await cell.locator('.month-date').click();await expect(cell.locator('time')).toHaveCount(0);
  await toggle(true);await expect(cell.locator(`[data-task-id="${tasks[0].id}"] time`)).toHaveText('09:00–10:00');
  await expect(page.locator('.month-week.is-expanded')).toHaveCount(1);
  await toggle(false);
  await expect.poll(async()=>page.evaluate(async()=>(await window.aDesktop!.request<{data:{settings:{showTimes:boolean}}}>('preference',{contextKey:'calendar-display'})).data.settings.showTimes)).toBe(false);
  await page.reload();await page.getByRole('button',{name:'日历',exact:true}).first().click();await expect(page.locator('.compact-month')).toHaveAttribute('data-month-display','week');await expect(page.locator('.compact-month time')).toHaveCount(0);
 }finally{await app.close();}
});


test('移除底部未安排日期与全部事项管理，保留无日期事项数据',async()=>{
 const {app,page}=await fixture();
 try{
  const id=await page.evaluate(async()=>{const task=(await window.aDesktop!.request<{data:{id:string}}>('createTask',{title:'无日期事项保留',directCalendar:true})).data;return task.id;});
  await expect(page.locator('.calendar-view .unscheduled')).toHaveCount(0);await expect(page.getByText('未安排日期',{exact:true})).toHaveCount(0);
  await page.getByRole('button',{name:'总记录',exact:true}).first().click();
  await expect(page.getByRole('table')).toBeVisible();await expect(page.getByRole('button',{name:'管理全部事项',exact:true})).toHaveCount(0);
  await expect(page.getByText(/历史数据待核对/)).toHaveCount(0);
  const retained=await page.evaluate(async id=>(await window.aDesktop!.request<{data:{title:string}}>('task',{id})).data,id);expect(retained.title).toBe('无日期事项保留');
 }finally{await app.close();}
});


test('习惯仅浅字标签，浮层底部新增，右击打开同日原计划',async()=>{
 const {app,page,date,source}=await fixture();
 try{
  const cell=page.locator(`.month-day[data-calendar-date="${date}"]`);await cell.locator('.month-more').click();
  const preview=page.locator('.calendar-day-preview');const badge=preview.locator('.month-habit-label').first();await expect(badge).toHaveText('习惯');await expect(badge).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  await expect(preview.getByRole('button',{name:'打开当天计划',exact:true})).toHaveCount(0);await preview.getByRole('button',{name:'新增事项',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'新建事项',exact:true});await expect(dialog).toContainText(date);await dialog.getByLabel('新事项名称',{exact:true}).fill('浮层底部新增验收');await dialog.getByRole('button',{name:'创建',exact:true}).click();await expect(dialog).toHaveCount(0);
  await expect(preview.getByRole('button',{name:'浮层底部新增验收',exact:true})).toBeVisible();await page.keyboard.press('Escape');
  await cell.locator('.month-date').click({button:'right'});await expect(page.getByRole('menu').getByRole('button',{name:'新建事项',exact:true})).toHaveCount(0);
  await page.getByRole('menu').getByRole('button',{name:'打开当天计划',exact:true}).click();await expect(page.getByLabel('事项名称').filter({visible:true}).last()).toBeVisible();
  await expect.poll(()=>page.getByLabel('事项名称').evaluateAll((els:HTMLTextAreaElement[])=>els.some(el=>el.value==='浮层底部新增验收'))).toBe(true);
  const plans=await page.evaluate(async date=>(await window.aDesktop!.request<{data:{nodes:{id:string;planDate?:string}[]}}>('bootstrap',{})).data.nodes.filter(node=>node.planDate===date).map(node=>node.id),date);expect(plans).toEqual([source]);
 }finally{await app.close();}
});
