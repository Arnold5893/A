import { test, expect, _electron as electron } from '@playwright/test';
import { openEmailLogin } from './auth';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
test('空白文档自由输入、分栏、保存重载',async()=>{
 const email=`editor-${randomUUID()}@example.com`,password='Editor-password-123';
 await fetch('http://localhost:3101/api/auth/sign-up/email',{method:'POST',headers:{'Content-Type':'application/json',Origin:'http://localhost:3101'},body:JSON.stringify({email,password,name:'编辑器验收',timezone:'Asia/Shanghai'})});
 const dir=resolve(`.local/editor-${randomUUID()}`);await mkdir(dir,{recursive:true});await writeFile(resolve(dir,'config.json'),JSON.stringify({serverUrl:'http://localhost:3101'}));
 const app=await electron.launch({...(process.env.A_TEST_EXECUTABLE?{executablePath:resolve(process.env.A_TEST_EXECUTABLE),args:[]}:{args:[resolve('apps/desktop')]}),env:{...process.env,A_USER_DATA:dir}});
 try{const page=await app.firstWindow();await openEmailLogin(page);await page.getByLabel('邮箱',{exact:true}).fill(email);await page.getByLabel('密码',{exact:true}).fill(password);await page.getByRole('button',{name:'登录',exact:true}).click();await expect(page.getByLabel('文档标题')).toBeVisible();
 await page.getByRole('button',{name:'设置',exact:true}).click();
 await expect(page.locator('.settings-navigation').getByRole('button',{name:'模板',exact:true})).toHaveCount(0);
 await page.locator('.settings-navigation').getByRole('button',{name:'工作区',exact:true}).click();
 await expect(page.getByLabel('每日模板',{exact:true})).toHaveCount(0);
 await page.getByRole('dialog',{name:'设置',exact:true}).getByRole('button',{name:'关闭',exact:true}).click();
 const folder=await page.evaluate(async()=>{const result=await window.aDesktop!.request<{data:{settings:{dailyPlanFolderId:string}}}>('bootstrap');return result.data.settings.dailyPlanFolderId;});
 await page.locator(`[data-node-id="${folder}"] .tree-label`).click({button:'right'});
 await expect(page.getByRole('button',{name:'默认模板',exact:true})).toHaveCount(0);
 await expect(page.getByRole('button',{name:'文件名默认前缀',exact:true})).toBeVisible();
 await page.keyboard.press('Escape');

 await page.getByRole('button',{name:'新建',exact:true}).click();await page.getByRole('button',{name:'新建文档',exact:true}).click();await expect(page.getByLabel('文档标题')).toHaveValue('未命名');await page.getByLabel('文档标题').fill('自由输入验收');await page.getByLabel('文档标题').press('Home');await page.getByLabel('文档标题').press('Enter');await expect(page.getByLabel('文档标题')).toBeFocused();await page.getByLabel('文档标题').press('End');await page.getByLabel('文档标题').dispatchEvent('keydown',{key:'Enter',isComposing:true});await expect(page.getByLabel('文档标题')).toBeFocused();await page.getByLabel('文档标题').press('Enter');await expect(page.getByLabel('文档正文')).toBeFocused();await page.getByLabel('文档正文').pressSequentially('中文草稿 / 普通字符');await page.keyboard.press('Control+s');await expect(page.getByText('已保存',{exact:true})).toBeVisible();
 await page.getByLabel('文档正文').click({button:'right',position:{x:250,y:30}});await page.getByRole('button',{name:'二栏',exact:true}).click();await expect(page.locator('.column')).toHaveCount(2);await page.locator('.column p').nth(0).click();await page.keyboard.type('左栏内容');await page.locator('.column p').nth(1).click();await page.keyboard.type('右栏内容');await page.keyboard.press('Control+s');await expect(page.getByText('已保存',{exact:true})).toBeVisible();
 await page.reload();await expect(page.getByRole('button',{name:'Today',exact:true})).toBeVisible();await page.keyboard.press('Control+k');await page.getByRole('button',{name:'自由输入验收',exact:true}).click();await expect(page.getByLabel('文档正文')).toContainText('中文草稿 / 普通字符');await expect(page.getByLabel('文档正文')).toContainText('左栏内容');await expect(page.getByLabel('文档正文')).toContainText('右栏内容');await expect(page.locator('.column')).toHaveCount(2);
 await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1920,1080));await page.screenshot({path:'docs/screenshots/editor-columns.png'});
 await page.getByRole('button',{name:'新建',exact:true}).click();await page.getByRole('button',{name:'新建文档',exact:true}).click();
 await expect(page.getByLabel('文档正文')).toHaveText('');await expect(page.locator('.task-reference')).toHaveCount(0);
 }finally{await app.close();}
});
