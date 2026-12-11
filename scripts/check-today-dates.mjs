import { _electron as electron, expect } from '@playwright/test';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fromZonedTime } from 'date-fns-tz';
import { addDays, format, parseISO } from 'date-fns';
const profile=resolve('.local/today-dates-'+randomUUID());
const launch=()=>electron.launch({args:[resolve('apps/desktop')],env:{...process.env,A_USER_DATA:profile}});
let app=await launch();
try{
 let page=await app.firstWindow();const title=()=>page.getByLabel('文档标题',{exact:true});
 await expect(title()).toBeVisible({timeout:30000});
 const request=(operation,input)=>page.evaluate(async({operation,input})=>(await window.aDesktop.request(operation,input)).data,{operation,input});
 const date=await page.locator('.today-date-control .date-trigger').innerText();
 const initial=await request('resolveToday',{date});const bootstrap=await request('bootstrap');
 await expect(page.getByRole('button',{name:'内容',exact:true})).toHaveCount(0);
 const pick=async(value)=>{await page.locator('.today-date-control .date-trigger').click();await expect(page.locator('.date-picker').getByRole('button',{name:'清除',exact:true})).toHaveCount(0);await page.getByLabel('输入日期',{exact:true}).fill(value);await page.getByLabel('输入日期',{exact:true}).press('Enter');};
 const past=format(addDays(parseISO(date),-3),'yyyy-MM-dd');
 await pick(past);await expect(page.getByRole('heading',{name:'该日期还没有计划',exact:true})).toBeVisible();
 await expect(title()).toHaveCount(0);await page.screenshot({path:'.local/notes/screenshots/today-date-empty.png'});
 await page.getByRole('button',{name:'创建该日计划',exact:true}).click();await expect(title()).toBeVisible();
 const historical=await request('resolveToday',{date:past});
 await title().fill('改名不影响每日索引');await title().press('Enter');await expect(title()).not.toBeFocused();
 await expect.poll(async()=>(await request('bootstrap')).nodes.find(n=>n.id===historical.documentId).title).toBe('改名不影响每日索引');
 await page.getByRole('button',{name:'Today',exact:true}).click();await expect(page.locator('.today-date-control .date-trigger')).toHaveText(date);await expect(title()).not.toHaveValue('改名不影响每日索引');
 await pick(past);await expect(title()).toHaveValue('改名不影响每日索引');
 await page.getByRole('button',{name:'Today',exact:true}).click();
 const remove=async()=>{await page.getByRole('main').getByRole('button',{name:'文档菜单',exact:true}).click();await page.getByRole('button',{name:'移入回收站',exact:true}).click();};
 await remove();await expect(page.getByRole('heading',{name:'该日计划已删除',exact:true})).toBeVisible();await page.reload();await expect(page.getByRole('heading',{name:'该日计划已删除',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'恢复计划',exact:true}).click();await expect(title()).toBeVisible();if((await request('resolveToday',{date})).documentId!==initial.documentId)throw Error('Restore changed identity');
 await remove();await expect(page.getByRole('heading',{name:'该日计划已删除',exact:true})).toBeVisible();await page.getByRole('button',{name:'重新创建该日计划',exact:true}).click();await expect(title()).toBeVisible();
 const replacement=await request('resolveToday',{date});if(replacement.documentId===initial.documentId)throw Error('Recreate restored deleted file');
 await page.reload();await expect(title()).toBeVisible();if((await request('resolveToday',{date})).documentId!==replacement.documentId)throw Error('Reload duplicated plan');
 await page.getByRole('button',{name:'设置',exact:true}).click();await page.locator('.settings-navigation').getByRole('button',{name:'工作区',exact:true}).click();
 const folder=await request('createNode',{kind:'folder',title:'每日计划测试目录'});
 await request('settings',{dailyPlanFolderId:folder.id});await page.reload();await expect(title()).toBeVisible();

 const switched=await request('resolveToday',{date});if(switched.documentId!==replacement.documentId)throw Error('Changing folder replaced the existing daily plan');const future=await request('resolveToday',{date:'2097-03-15',create:true});if((await request('bootstrap')).nodes.find(n=>n.id===future.documentId).parentId!==folder.id)throw Error('Daily folder not applied');
 await page.screenshot({path:'.local/notes/screenshots/today-date-plan.png'});
 // Simulate the renderer clock crossing local midnight; the target plan is real server data.
 const tomorrow=format(addDays(parseISO(date),1),'yyyy-MM-dd');const next=await request('resolveToday',{date:tomorrow,create:true});
 await page.clock.install({time:fromZonedTime(date+'T23:59:58',bootstrap.user.timezone)});
 await page.reload();await expect(title()).toBeVisible();await page.clock.fastForward(1800);
 const body=page.getByLabel('文档正文',{exact:true});await body.click();await body.pressSequentially('跨日保留正文');await page.clock.fastForward(4000);
 await expect(page.locator('.today-date-control .date-trigger')).toHaveText(tomorrow);await expect(title()).toBeVisible();
 await expect.poll(async()=>(await request('bootstrap')).nodes.find(n=>n.id===next.documentId).title).toBe(await title().inputValue());
 await expect.poll(async()=>JSON.stringify((await request('document',{id:switched.documentId})).content)).toContain('跨日保留正文');
 await page.clock.resume();await app.close();app=await launch();page=await app.firstWindow();await expect(title()).toBeVisible({timeout:30000});await expect(page.locator('.today-date-control .date-trigger')).toHaveText(date);
 console.log('PASS: daily entry, explicit empty-date creation, rename/index identity, every Today click returns to today, delete/reload/restore/recreate, settings folder, simulated midnight switch, restart returns to actual today');
}finally{await app.close();}
