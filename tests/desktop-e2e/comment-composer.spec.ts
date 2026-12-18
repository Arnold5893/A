import {test,expect} from '@playwright/test';
import {launchApp} from './launch';
import {randomUUID} from 'node:crypto';
import {mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import type {TaskDTO} from '../../packages/contracts/index.js';
import {openLocalWorkspace} from './auth';

test('评论输入：回车发送，Shift+回车换行',async()=>{
 const dir=resolve('.local/comment-enter-'+randomUUID());await mkdir(dir,{recursive:true});
 const app=await launchApp({userData:dir});
 try{
  const page=await app.firstWindow();await openLocalWorkspace(page);
  const id=await page.evaluate(async()=>{
   const task=(await window.aDesktop!.request<{data:TaskDTO}>('createTask',{title:'评论回车验收',recordDate:'2026-12-12',directRecords:true})).data;
   await window.aDesktop!.request('savePreference',{contextKey:'records',dateFilter:{mode:'all',unit:'week',count:1}});
   return task.id;
  });
  await page.getByRole('button',{name:'总记录',exact:true}).first().click();
  const row=page.locator(`[data-record-row="${id}"]`);await row.hover();await row.locator('.row-discussion').click();
  const popover=page.locator('.discussion-popover');await expect(popover).toBeVisible();
  const box=popover.getByLabel('评论内容',{exact:true});
  await box.click();await page.keyboard.type('第一行');
  await page.keyboard.press('Shift+Enter');await page.keyboard.type('第二行');
  expect(await box.inputValue()).toBe('第一行\n第二行');
  await page.keyboard.press('Enter');
  const posted=popover.locator('.comment-main').last();
  await expect(posted).toContainText('第一行');
  await expect(posted).toContainText('第二行');
  await expect(box).toHaveValue('');
 }finally{await app.close();}
});
