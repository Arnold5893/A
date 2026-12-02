import { test, expect, _electron as electron } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { openEmailLogin } from './auth';
test('紧凑月历与中性灰度',async()=>{
 const email=`delete-${randomUUID()}@example.com`,password='Delete-password-123';
 const registered=await fetch('http://localhost:3101/api/auth/sign-up/email',{method:'POST',headers:{'Content-Type':'application/json',Origin:'http://localhost:3101'},body:JSON.stringify({email,password,name:'删除验收',timezone:'Asia/Shanghai'})});expect(registered.ok).toBe(true);
 const dir=resolve(`.local/delete-e2e-${randomUUID()}`);await mkdir(dir,{recursive:true});await writeFile(resolve(dir,'config.json'),JSON.stringify({serverUrl:'http://localhost:3101'}));
 const app=await electron.launch({args:[resolve('apps/desktop')],env:{...process.env,A_USER_DATA:dir,...(process.env.A_TEST_RENDERER_URL?{ELECTRON_RENDERER_URL:process.env.A_TEST_RENDERER_URL}:{})}});
 try{
  const page=await app.firstWindow();await openEmailLogin(page);await page.getByLabel('邮箱',{exact:true}).fill(email);await page.getByLabel('密码',{exact:true}).fill(password);await page.getByRole('button',{name:'登录',exact:true}).click();await expect(page.getByLabel('事项名称').first()).toBeVisible();
  await page.getByRole('button',{name:'日历',exact:true}).first().click();await expect(page.locator('.a-day-cell').first()).toBeVisible();
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1460,900));
  const inspect=()=>page.evaluate(()=>{const pick=(selector:string)=>{const e=document.querySelector<HTMLElement>(selector)!;if(!e)return null;const s=getComputedStyle(e),r=e.getBoundingClientRect();return {width:r.width,height:r.height,color:s.color,background:s.backgroundColor,border:s.borderColor,minHeight:s.minHeight};};return {viewport:{width:innerWidth,height:innerHeight},canvas:pick('.canvas'),grid:pick('.calendar-grid'),cell:pick('.a-day-cell'),weekend:pick('.a-weekend'),event:pick('.month-task'),nav:pick('.nav-row'),sidebar:pick('.sidebar')};});
  await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())))));
  const current=await inspect();await page.screenshot({path:'test-results/calendar-current.png'});
  const checkMono=async()=>{
   await expect(page.locator('.a-weekend').first()).toHaveCSS('background-color','rgb(250, 250, 250)');
   await expect(page.locator('.nav-row').first()).toHaveCSS('color','rgb(85, 85, 85)');
   await expect(page.locator('.sidebar')).toHaveCSS('border-right-color','rgb(238, 238, 238)');
   await expect(page.locator('.month-task').first()).toHaveCSS('border-top-width','0px');
   await expect(page.locator('.month-task').first()).toHaveCSS('min-height','30px');
  };
  await checkMono();
  await page.locator('.month-date.is-today').click();const preview=page.locator('.calendar-day-preview');await expect(preview).toBeVisible();
  const close=preview.getByLabel('关闭当天清单',{exact:true});await close.hover();await page.waitForTimeout(450);await expect(page.getByRole('tooltip')).toHaveCount(0);await close.click();
  expect(current.grid!.width).toBeLessThanOrEqual(current.canvas!.width);
  expect(current.cell!.height).toBeGreaterThan(70);expect(current.cell!.height).toBeLessThan(240);
  await page.getByRole('button',{name:/^设置/}).click();await page.getByRole('button',{name:'界面',exact:true}).click();
  await page.locator('.theme-option').filter({hasText:'海蓝'}).click();
  await expect(page.locator('.a-weekend').first()).toHaveCSS('background-color','rgb(233, 240, 247)');
  await expect(page.locator('.month-task').first()).toHaveCSS('min-height','30px');
  await page.locator('.theme-option').filter({hasText:'黑白'}).click();await checkMono();
  await page.getByRole('dialog').getByLabel('关闭',{exact:true}).click();await page.reload();
  await expect(page.getByLabel('事项名称').first()).toBeVisible();
  await page.getByRole('button',{name:'日历',exact:true}).first().click();await checkMono();
  await page.screenshot({path:'test-results/calendar-restored.png'});
 }finally{await app.close();}
});
