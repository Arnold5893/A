import {test,expect,_electron as electron} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {today,shiftDay} from '../../packages/date/index.js';
import {openEmailLogin} from './auth';
test('旧空配置恢复时间升序，新增不生成手动排序，拖拽后重开保留',async()=>{
 const email=`record-order-${randomUUID()}@example.com`,password='Record-order-password-123';
 expect((await fetch('http://localhost:3101/api/auth/sign-up/email',{method:'POST',headers:{'Content-Type':'application/json',Origin:'http://localhost:3101'},body:JSON.stringify({email,password,name:'记录顺序验收',timezone:'Asia/Shanghai'})})).ok).toBe(true);
 const dir=resolve(`.local/record-order-${randomUUID()}`);await mkdir(dir,{recursive:true});await writeFile(resolve(dir,'config.json'),JSON.stringify({serverUrl:'http://localhost:3101'}));const app=await electron.launch({args:[resolve('apps/desktop')],env:{...process.env,A_USER_DATA:dir}});
 try{
  const page=await app.firstWindow();await openEmailLogin(page);await page.getByLabel('邮箱',{exact:true}).fill(email);await page.getByLabel('密码',{exact:true}).fill(password);await page.getByRole('button',{name:'登录',exact:true}).click();await expect(page.getByLabel('文档标题')).toBeVisible();
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1960,1000));
  const day=today('Asia/Shanghai');const ids=await page.evaluate(async dates=>{const ids=[];for(const date of dates)ids.push((await window.aDesktop!.request<{data:{id:string}}>('createTask',{title:'顺序验收 '+date,recordDate:date,directRecords:true})).data.id);await window.aDesktop!.request('savePreference',{contextKey:'records',sorting:[],rowOrder:[],dateFilter:{mode:'all',unit:'week',count:1},order:[],visibility:{},sizing:{},names:{},hideHabits:false});return ids;},[shiftDay(day,-1),shiftDay(day,-4),shiftDay(day,-3)]);
  await page.getByRole('button',{name:'总记录',exact:true}).first().click();const rows=page.locator('[data-record-row]');await expect(rows.first()).toHaveAttribute('data-record-row',ids[1]);await expect(rows.nth(1)).toHaveAttribute('data-record-row',ids[2]);await expect(rows.nth(2)).toHaveAttribute('data-record-row',ids[0]);
  await page.getByRole('button',{name:'新记录',exact:true}).click();await expect(rows.last().getByRole('textbox',{name:'计划 / 事项',exact:true})).toHaveValue('');const addedId=(await rows.last().getAttribute('data-record-row'))!;
  const preference=()=>page.evaluate(async()=>(await window.aDesktop!.request<{data:{settings:{sorting:{id:string;desc:boolean}[];rowOrder?:string[]}}}>('preference',{contextKey:'records'})).data.settings);
  await expect.poll(async()=>(await preference()).sorting).toEqual([{id:'recordDate',desc:false}]);expect((await preference()).rowOrder??[]).toEqual([]);
  await rows.last().locator('.row-drag').scrollIntoViewIfNeeded();const handle=(await rows.last().locator('.row-drag').boundingBox())!,first=(await rows.first().boundingBox())!;await page.mouse.move(handle.x+handle.width/2,handle.y+handle.height/2);await page.mouse.down();await page.mouse.move(handle.x+handle.width/2,first.y+first.height/2,{steps:12});await page.mouse.up();await expect(rows.first()).toHaveAttribute('data-record-row',addedId);await expect.poll(async()=>(await preference()).rowOrder?.[0]).toBe(addedId);
  await page.reload();await page.getByRole('button',{name:'总记录',exact:true}).first().click();await expect(rows.first()).toHaveAttribute('data-record-row',addedId);
  await page.getByRole('button',{name:'排序',exact:true}).click();await page.getByRole('button',{name:'恢复时间顺序',exact:true}).click();await expect(rows.first()).toHaveAttribute('data-record-row',ids[1]);await expect(rows.last()).toHaveAttribute('data-record-row',addedId);
 }finally{await app.close();}
});
