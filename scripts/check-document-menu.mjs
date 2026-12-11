import { _electron as electron, expect } from '@playwright/test';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
const app=await electron.launch({args:[resolve('apps/desktop')],env:{...process.env,A_USER_DATA:resolve('.local/document-menu-'+randomUUID())}});
try{
 const page=await app.firstWindow();await expect(page.getByLabel('文档标题',{exact:true})).toBeVisible({timeout:30000});
 const request=(operation,input)=>page.evaluate(async({operation,input})=>(await window.aDesktop.request(operation,input)).data,{operation,input});
 const b=await request('bootstrap');const name=await page.getByLabel('文档标题',{exact:true}).inputValue();const id=b.nodes.find(n=>n.title===name).id;
 const open=()=>page.getByRole('main').getByRole('button',{name:'文档菜单',exact:true}).click();
 await open();const menu=page.locator('.popover.menu').filter({has:page.locator('.document-toggle')});await expect(menu.getByRole('checkbox')).toHaveCount(0);
 await expect(page.getByRole('button',{name:'选择内容：插入参与记录组',exact:true})).toHaveCount(0);
 await expect(menu.getByRole('button',{name:'日历',exact:true})).toHaveCount(0);await expect(menu.getByRole('button',{name:'总记录',exact:true})).toHaveCount(0);
 const original=await request('document',{id});const count=original.tasks.length;
 for(const [label,key]of [['加入习惯','includeHabits']]){
  const button=menu.getByRole('button',{name:label,exact:true});await expect(button).toHaveAttribute('aria-pressed','true');
  await button.click();await expect(button).toHaveAttribute('aria-pressed','false');
  if(await button.evaluate(el=>getComputedStyle(el).backgroundColor)!=='rgba(0, 0, 0, 0)')throw new Error('Unselected toggle retains background');
  const off=await request('document',{id});if(off[key]!==false||off.tasks.length!==count)throw new Error('Toggle state or task identity changed incorrectly');
  if(key!=='includeHabits'&&off.groups.some(g=>g[key==='calendarDefault'?'calendarEnabled':'recordsEnabled']))throw new Error('Connection did not update group scope');
  await button.click();await expect(button).toHaveAttribute('aria-pressed','true');
  if(await button.evaluate(el=>getComputedStyle(el).backgroundColor)==='rgba(0, 0, 0, 0)')throw new Error('Selected toggle has no background');
 }
 await page.screenshot({path:'.local/notes/screenshots/document-menu-background-toggles.png'});await page.keyboard.press('Escape');
 await page.getByLabel('文档正文',{exact:true}).locator(':scope > p').last().click({button:'right'});
 const context=page.locator('.context-card');
 for(const label of ['参与记录的待办','文档集合','总记录','转换为参与记录','转回普通内容'])await expect(context.getByRole('button',{name:label,exact:true})).toHaveCount(0);
 const items=context.locator('[data-no-tooltip]');if(await items.count()!==14)throw new Error('Unexpected insert options');
 for(let i=0;i<await items.count();i++){await items.nth(i).hover();await page.waitForTimeout(400);await expect(page.getByRole('tooltip')).toHaveCount(0);await expect(items.nth(i)).not.toHaveAttribute('title');}
 await page.screenshot({path:'.local/notes/screenshots/compact-insert-menu.png'});await page.keyboard.press('Escape');
 await page.getByRole('button',{name:'收起侧栏',exact:true}).hover();await expect(page.getByRole('tooltip')).toBeVisible();
 const final=await request('document',{id});if(final.tasks.length!==count||final.tasks.some(t=>!original.tasks.some(o=>o.id===t.id)))throw new Error('Menu changes replaced existing records');
 console.log('PASS: background-only toggles persist real connection/habit state, removed insert entries, all insert hover tips suppressed, other tooltips and existing task identities retained');
}finally{await app.close();}
