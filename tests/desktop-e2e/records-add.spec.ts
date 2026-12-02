import { test, expect, _electron as electron } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { openEmailLogin } from './auth';
test('表格删列后新增按钮贴边，底部唯一入口不创建空记录',async()=>{
 const email=`delete-${randomUUID()}@example.com`,password='Delete-password-123';
 const registered=await fetch('http://localhost:3101/api/auth/sign-up/email',{method:'POST',headers:{'Content-Type':'application/json',Origin:'http://localhost:3101'},body:JSON.stringify({email,password,name:'删除验收',timezone:'Asia/Shanghai'})});expect(registered.ok).toBe(true);
 const dir=resolve(`.local/delete-e2e-${randomUUID()}`);await mkdir(dir,{recursive:true});await writeFile(resolve(dir,'config.json'),JSON.stringify({serverUrl:'http://localhost:3101'}));
 const app=await electron.launch({args:[resolve('apps/desktop')],env:{...process.env,A_USER_DATA:dir,...(process.env.A_TEST_RENDERER_URL?{ELECTRON_RENDERER_URL:process.env.A_TEST_RENDERER_URL}:{})}});
 try{
  const page=await app.firstWindow();await openEmailLogin(page);await page.getByLabel('邮箱',{exact:true}).fill(email);await page.getByLabel('密码',{exact:true}).fill(password);await page.getByRole('button',{name:'登录',exact:true}).click();await expect(page.getByLabel('事项名称').first()).toBeVisible();
  await page.evaluate(async()=>{await window.aDesktop!.request('createField',{name:'待删除属性',type:'text'});});await page.reload();
  await page.getByRole('button',{name:'总记录',exact:true}).first().click();await expect(page.getByRole('table')).toBeVisible();
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1960,900));
  await page.getByRole('button',{name:'待删除属性列菜单',exact:true}).click();await page.getByRole('button',{name:'移除自定义列',exact:true}).click();
  await expect(page.getByRole('button',{name:'待删除属性列菜单',exact:true})).toHaveCount(0);
  const gap=()=>page.evaluate(()=>document.querySelector('.table-edge-record-column')!.getBoundingClientRect().left-document.querySelector('.task-data-table')!.getBoundingClientRect().right);
  await expect.poll(gap).toBeLessThan(2);expect(await gap()).toBeGreaterThanOrEqual(-1);
  await expect(page.getByPlaceholder('输入事项标题后按 Enter 创建')).toHaveCount(0);
  await page.getByRole('button',{name:'关联资料列菜单',exact:true}).click();await page.getByRole('button',{name:'隐藏',exact:true}).click();await expect.poll(gap).toBeLessThan(2);
  const resizer=page.locator('th[data-column-id="title"] .column-resizer');const rect=await resizer.boundingBox();if(!rect)throw Error('Missing resizer');await page.mouse.move(rect.x+2,rect.y+20);await page.mouse.down();await page.mouse.move(rect.x+60,rect.y+20,{steps:4});await page.mouse.up();await expect.poll(gap).toBeLessThan(2);
  const before=await page.locator('[data-record-row]').evaluateAll(els=>els.map(e=>e.getAttribute('data-record-row')));
  await page.getByRole('button',{name:'在底部新增行',exact:true}).click();const input=page.getByLabel('新记录标题',{exact:true});await expect(input).toBeFocused();await input.press('Enter');
  await expect(page.locator('[data-record-row]')).toHaveCount(before.length);
  await input.fill('底部新增验收');await input.dispatchEvent('keydown',{key:'Enter',isComposing:true});await expect(page.locator('[data-record-row]')).toHaveCount(before.length);await input.press('Enter');
  await expect(page.locator('[data-record-row]')).toHaveCount(before.length+1);
  await expect(page.locator('[data-record-row]').last().getByLabel('计划 / 事项')).toHaveValue('底部新增验收');
  expect(await page.locator('[data-record-row]').evaluateAll(els=>els.slice(0,-1).map(e=>e.getAttribute('data-record-row')))).toEqual(before);
  await page.reload();await page.getByRole('button',{name:'总记录',exact:true}).first().click();
  await expect(page.locator('[data-record-row]').last().getByLabel('计划 / 事项')).toHaveValue('底部新增验收');
 }finally{await app.close();}
});
