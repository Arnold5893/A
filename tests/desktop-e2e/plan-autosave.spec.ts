import { test, expect, _electron as electron, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { openLocalWorkspace } from './auth';
import type { DocumentDTO, BootstrapDTO } from '../../packages/contracts/index.js';
const document = (page:Page)=>page.evaluate(async()=>{const boot=(await window.aDesktop!.request<{data:BootstrapDTO}>('bootstrap')).data;const id=boot.nodes.find(n=>n.planDate)!.id;return (await window.aDesktop!.request<{data:DocumentDTO}>('document',{id})).data;});
test('无占位内容、输入自动同步、输入法草稿和习惯替换撤销',async()=>{

 const dir=resolve(`.local/autosave-e2e-${randomUUID()}`);await mkdir(dir,{recursive:true});await writeFile(resolve(dir,'config.json'),JSON.stringify({serverUrl:'http://localhost:3101'}));
 const app=await electron.launch({args:[resolve('apps/desktop')],env:{...process.env,A_USER_DATA:dir}});
 try{
  const page=await app.firstWindow();await openLocalWorkspace(page);
  await expect(page.getByLabel('事项名称').first()).toBeVisible();await expect(page.getByLabel('新事项标题')).toHaveCount(0);await expect(page.getByPlaceholder('输入事项',{exact:true})).toHaveCount(0);await expect(page.getByLabel('空白事项')).toHaveCount(0);
  const original=await document(page),habit=original.tasks.find(t=>t.habitId)!;
  await page.locator(`[data-task-id="${habit.id}"] textarea.task-title`).press('Enter');
  let draft=page.getByLabel('新事项标题');await expect(draft).toBeFocused();await expect(draft.locator('xpath=..').getByRole('checkbox')).toBeVisible();await expect(page.getByLabel('新事项完成框')).toBeDisabled();
  const rowCount=await page.locator('.task-reference').count();await draft.press('Shift+Enter');await expect(draft).toHaveValue('\n');await expect(page.locator('.task-reference')).toHaveCount(rowCount);await expect(page.getByLabel('新事项完成框')).toHaveCount(1);
  await draft.fill('无需回车同步');await expect.poll(async()=>(await document(page)).tasks.filter(t=>t.title==='无需回车同步').length).toBe(1);
  await expect(page.getByLabel('新事项标题')).toHaveCount(0);
  const created=(await document(page)).tasks.find(t=>t.title==='无需回车同步')!;const input=page.locator(`[data-task-id="${created.id}"] textarea`);
  await input.press('Enter');draft=page.getByLabel('新事项标题');await draft.dispatchEvent('compositionstart');await draft.fill('中文组合草稿');
  await page.waitForTimeout(950);expect((await document(page)).tasks.some(t=>t.title==='中文组合草稿')).toBe(false);
  const savedDraft=await page.evaluate(async id=>window.aDesktop!.draft.read(id),original.nodeId);expect(JSON.stringify(savedDraft)).toContain('中文组合草稿');
  await draft.dispatchEvent('keydown',{key:'Enter',isComposing:true});await expect(page.getByLabel('新事项标题')).toHaveCount(1);
  await draft.dispatchEvent('compositionend');await expect.poll(async()=>(await document(page)).tasks.filter(t=>t.title==='中文组合草稿').length).toBe(1);
  const composed=(await document(page)).tasks.find(t=>t.title==='中文组合草稿')!;
  await page.locator(`[data-task-id="${composed.id}"] textarea`).press('Enter');await page.getByLabel('新事项标题').press('Enter');await expect(page.getByLabel('新事项标题')).toHaveCount(0);
  await page.locator(`[data-task-id="${composed.id}"] textarea`).press('Enter');draft=page.getByLabel('新事项标题');await draft.dispatchEvent('compositionstart');await draft.fill('重载恢复的草稿');
  await expect.poll(async()=>JSON.stringify(await page.evaluate(async id=>window.aDesktop!.draft.read(id),original.nodeId))).toContain('重载恢复的草稿');
  await page.reload();await page.getByRole('button',{name:'恢复草稿',exact:true}).click();await expect.poll(async()=>(await document(page)).tasks.filter(t=>t.title==='重载恢复的草稿').length).toBe(1);
  await page.locator(`[data-task-id="${habit.id}"] textarea`).click({button:'right'});await page.getByRole('button',{name:'替换为普通事项',exact:true}).click();
  await expect.poll(async()=>(await document(page)).tasks.some(t=>t.id===habit.id)).toBe(false);
  let doc=await document(page);const replacement=doc.tasks.find(t=>t.title===habit.title&&!t.habitId)!;expect(replacement).toBeTruthy();expect(replacement.actualSeconds).toBe(0);expect(replacement.completed).toBe(false);
  await page.locator('.prose-editor > p').last().click();await page.keyboard.press('Control+z');
  await expect.poll(async()=>(await document(page)).tasks.some(t=>t.id===habit.id)).toBe(true);
  doc=await document(page);expect(doc.tasks.some(t=>t.id===replacement.id)).toBe(false);
  const records=await page.evaluate(async()=> (await window.aDesktop!.request<{data:{id:string}[]}>('records',{})).data);expect(records.some(t=>t.id===replacement.id)).toBe(false);
  await page.keyboard.press('Control+y');await expect.poll(async()=>(await document(page)).tasks.some(t=>t.id===replacement.id)).toBe(true);expect((await document(page)).tasks.some(t=>t.id===habit.id)).toBe(false);
  await page.locator('.prose-editor > p').last().click();await expect(page.getByLabel('新事项标题')).toHaveCount(0);await expect(page.locator('.plan-draft')).toHaveCount(0);await page.screenshot({path:'test-results/plan-autosave.png'});
 }finally{await app.close();}
});
