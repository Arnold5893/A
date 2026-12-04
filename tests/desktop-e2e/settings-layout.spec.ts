import { test, expect, _electron as electron } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { openEmailLogin } from './auth';
test('设置大弹窗分栏滚动、快捷键搜索及窄窗口布局',async()=>{
 const email=`delete-${randomUUID()}@example.com`,password='Delete-password-123';
 const registered=await fetch('http://localhost:3101/api/auth/sign-up/email',{method:'POST',headers:{'Content-Type':'application/json',Origin:'http://localhost:3101'},body:JSON.stringify({email,password,name:'删除验收',timezone:'Asia/Shanghai'})});expect(registered.ok).toBe(true);
 const dir=resolve(`.local/delete-e2e-${randomUUID()}`);await mkdir(dir,{recursive:true});await writeFile(resolve(dir,'config.json'),JSON.stringify({serverUrl:'http://localhost:3101'}));
 const app=await electron.launch({args:[resolve('apps/desktop')],env:{...process.env,A_USER_DATA:dir,...(process.env.A_TEST_RENDERER_URL?{ELECTRON_RENDERER_URL:process.env.A_TEST_RENDERER_URL}:{})}});
 try{
  const page=await app.firstWindow();await openEmailLogin(page);await page.getByLabel('邮箱',{exact:true}).fill(email);await page.getByLabel('密码',{exact:true}).fill(password);await page.getByRole('button',{name:'登录',exact:true}).click();await expect(page.getByLabel('事项名称').first()).toBeVisible();
  await page.setViewportSize({width:1280,height:900});await page.keyboard.press('F1');const modal=page.locator('.settings-modal');await expect(modal).toBeVisible();
  const box=(await modal.boundingBox())!;expect(box.width).toBeGreaterThan(1100);expect(box.height).toBeGreaterThan(800);expect(box.x).toBeGreaterThanOrEqual(0);expect(box.y).toBeGreaterThanOrEqual(0);
  const details=modal.locator('.settings-details');expect(await details.evaluate(el=>el.scrollHeight>el.clientHeight)).toBe(true);await details.evaluate(el=>el.scrollTo(0,500));expect(await modal.locator('.settings-navigation').evaluate(el=>el.scrollTop)).toBe(0);
  await details.evaluate(el=>el.scrollTo(0,0));await page.screenshot({path:'test-results/settings-wide.png'});
  const search=page.getByLabel('搜索快捷键',{exact:true});await search.fill('页内查找');await expect(modal.locator('.shortcut-row')).toHaveCount(1);await expect(modal.locator('.shortcut-row')).toContainText('页内查找');await search.fill('zzzz-no-match');await expect(modal.getByText('未找到相关快捷键')).toBeVisible();await search.fill('');
  await modal.getByRole('button',{name:'账户',exact:true}).click();await expect(page.getByLabel('账户设置')).toBeVisible();expect(await details.evaluate(el=>el.scrollTop)).toBe(0);
  await modal.getByRole('button',{name:'界面',exact:true}).click();await expect(modal.locator('.theme-grid')).toBeVisible();
  for(const width of [800,520]){await page.setViewportSize({width,height:650});const b=(await modal.boundingBox())!;expect(b.width).toBeLessThanOrEqual(width);expect(b.height).toBeLessThanOrEqual(650);expect(await modal.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);expect(await details.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);await page.screenshot({path:`test-results/settings-${width}.png`});}
  await page.setViewportSize({width:1280,height:900});const navSearch=page.getByLabel('搜索设置',{exact:true});await navSearch.fill('zzzz-no-match');await expect(modal.getByText('未找到相关设置')).toBeVisible();await navSearch.fill('快捷键');await modal.getByRole('button',{name:'快捷键',exact:true}).click();await expect(navSearch).toHaveValue('快捷键');await expect(page.getByLabel('快捷键说明')).toBeVisible();await page.keyboard.press('Escape');await expect(modal).toHaveCount(0);
 }finally{await app.close();}
});
