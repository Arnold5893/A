import {test,expect,_electron as electron} from '@playwright/test';
import {randomUUID} from 'node:crypto';import {mkdir} from 'node:fs/promises';import {resolve} from 'node:path';
import {today,shiftDay} from '../../packages/date/index.js';
import {openLocalWorkspace} from './auth';

test('Today 日期固定、不再提供说明编辑，选择未创建日期后由按钮创建',async()=>{
 const dir=resolve('.local/today-identity-'+randomUUID());await mkdir(dir,{recursive:true});const app=await electron.launch({args:[resolve('apps/desktop')],env:{...process.env,A_USER_DATA:dir}});
 try{
  const page=await app.firstWindow();await openLocalWorkspace(page);const date=today('Asia/Shanghai');await expect(page.locator('.daily-plan-date')).toHaveText(date);
  const planTitle=page.getByLabel('文档标题',{exact:true});await expect(planTitle).toHaveAttribute('readonly','');
  await expect.poll(()=>page.evaluate(async date=>(await window.aDesktop!.request<{data:{nodes:{title:string;planDate:string}[]}}>('bootstrap')).data.nodes.find(n=>n.planDate===date)?.title,date)).toBe(date);
  await page.getByRole('button',{name:'文档菜单',exact:true}).click();await expect(page.getByText('计划所属日期',{exact:true})).toHaveCount(0);await page.keyboard.press('Escape');
  const future=shiftDay(date,8);await page.locator('.today-date-control .date-trigger').click();await page.getByLabel('输入日期',{exact:true}).fill(future);await page.getByLabel('输入日期',{exact:true}).press('Enter');
  await expect(page.getByRole('button',{name:'创建该日计划',exact:true})).toBeVisible();
  expect(await page.evaluate(async date=>(await window.aDesktop!.request<{data:{nodes:{planDate:string}[]}}>('bootstrap')).data.nodes.some(n=>n.planDate===date),future)).toBe(false);
  await page.getByRole('button',{name:'创建该日计划',exact:true}).click();await expect(page.locator('.daily-plan-date')).toHaveText(future);await expect(page.getByLabel('文档标题',{exact:true})).toHaveValue('');
  await page.screenshot({path:'.local/notes/screenshots/today-fixed-date.png'});
  await page.evaluate(async()=>{await window.aDesktop!.request('createTask',{title:'空关联验收',directRecords:true});await window.aDesktop!.request('savePreference',{contextKey:'records',dateFilter:{mode:'all',unit:'week',count:1}});});await page.getByRole('button',{name:'总记录',exact:true}).first().click();
  const relation=page.getByLabel('关联资料',{exact:true}).first();await expect(relation).toHaveValue('');await expect(relation).toHaveCSS('color','rgba(0, 0, 0, 0)');await expect(relation.locator('option').first()).toHaveText('无');
  await page.getByRole('button',{name:'进度列菜单',exact:true}).click();await expect(page.getByText('属性：百分比',{exact:true})).toHaveCount(0);await page.getByRole('heading',{name:'总记录',exact:true}).click();
  await relation.click();await expect.poll(()=>relation.evaluate(element=>element.matches(':open'))).toBe(true);await page.screenshot({path:'.local/notes/screenshots/empty-relation-options.png'});await page.keyboard.press('Escape');
 }finally{await app.close();}
});
