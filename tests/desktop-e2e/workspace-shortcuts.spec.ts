import { test, expect, _electron as electron } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { openLocalWorkspace } from './auth';
test('同步合并后查找、快捷键设置、习惯弹窗和导航入口可用',async()=>{

 const dir=resolve(`.local/delete-e2e-${randomUUID()}`);await mkdir(dir,{recursive:true});await writeFile(resolve(dir,'config.json'),JSON.stringify({serverUrl:'http://localhost:3101'}));
 const app=await electron.launch({args:[resolve('apps/desktop')],env:{...process.env,A_USER_DATA:dir,...(process.env.A_TEST_RENDERER_URL?{ELECTRON_RENDERER_URL:process.env.A_TEST_RENDERER_URL}:{})}});
 try{
  const page=await app.firstWindow();await openLocalWorkspace(page);await expect(page.getByLabel('事项名称').first()).toBeVisible();
  await page.keyboard.press('Control+f');await expect(page.locator('.find-bar')).toBeVisible();await page.keyboard.press('Escape');await expect(page.locator('.find-bar')).toHaveCount(0);
  await page.keyboard.press('F1');await expect(page.getByRole('dialog')).toBeVisible();await expect(page.locator('.settings-navigation .selected')).toHaveText('快捷键');await expect(page.getByLabel('快捷键说明')).toBeVisible();await page.keyboard.press('Escape');await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button',{name:'习惯',exact:true}).click();const habits=page.locator('.modal.habits');await expect(habits).toBeVisible();expect(await habits.locator('.habits-modal').evaluate(el=>el.clientHeight)).toBeGreaterThan(100);expect(await habits.locator('.habits-modal').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);await page.keyboard.press('Escape');await expect(habits).toHaveCount(0);
  await page.keyboard.press('Control+2');await expect(page.locator('.calendar-view')).toBeVisible();await page.keyboard.press('Control+3');await expect(page.locator('.records-view')).toBeVisible();
 }finally{await app.close();}
});
