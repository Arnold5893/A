import { _electron as electron, expect } from '@playwright/test';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
const app=await electron.launch({args:[resolve('apps/desktop')],env:{...process.env,A_USER_DATA:resolve('.local/dev-mode-'+randomUUID()),ELECTRON_RENDERER_URL:process.env.A_DEV_URL||'http://localhost:5174'}});
try{
 const page=await app.firstWindow();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await expect(page.getByLabel('事项名称')).toHaveCount(3,{timeout:30000});
 await expect(page.locator('.topbar .document-top-actions')).toBeVisible();
 await page.getByLabel('事项名称').first().fill('开发模式输入');
 await page.waitForTimeout(400);
 await expect(page.getByLabel('事项名称').first()).toBeFocused();
 await page.reload();
 await expect(page.getByLabel('事项名称').first()).toHaveValue('开发模式输入',{timeout:30000});
 if(errors.length)throw new Error(errors.join('\n'));
 console.log('PASS: actual Vite development renderer, editor loading, portal actions, live typing, reload; no page errors');
}finally{await app.close()}
