import { test, expect, _electron as electron } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { openLocalWorkspace } from './auth';
test('计划事项键盘删除、习惯灰底与多视图恢复',async()=>{

 const dir=resolve(`.local/delete-e2e-${randomUUID()}`);await mkdir(dir,{recursive:true});await writeFile(resolve(dir,'config.json'),JSON.stringify({serverUrl:'http://localhost:3101'}));
 const app=await electron.launch({args:[resolve('apps/desktop')],env:{...process.env,A_USER_DATA:dir,...(process.env.A_TEST_RENDERER_URL?{ELECTRON_RENDERER_URL:process.env.A_TEST_RENDERER_URL}:{})}});
 try{
  const page=await app.firstWindow();await openLocalWorkspace(page);await expect(page.locator('.task-reference')).toHaveCount(3);
  await expect(page.locator('.habit-repeat,.plan-drag,[data-task-drag-handle]')).toHaveCount(0);
  await expect(page.locator('.task-reference.is-habit')).toHaveCount(3);await expect(page.locator('.is-habit .plan-task-row').first()).toHaveCSS('background-color','rgb(245, 245, 245)');
  await expect(page.locator('.prose-editor > :first-child')).toHaveClass(/node-recordGroup/);
  const first=page.getByLabel('事项名称').nth(0),second=page.getByLabel('事项名称').nth(1);
  await first.focus();await first.press('Home');await first.press('ArrowDown');await expect(second).toBeFocused();
  await second.press('Home');await second.press('ArrowUp');await expect(first).toBeFocused();
  await first.fill('第一行\n第二行');await first.press('Home');await first.press('ArrowUp');await expect(first).toBeFocused();
  await expect.poll(()=>first.evaluate((el:HTMLTextAreaElement)=>el.selectionStart)).toBeLessThan(4);
  await first.fill('恢复文字');await first.press('Tab');
  const habitRow=page.locator('.task-reference').first();const habitId=await habitRow.getAttribute('data-task-id');
  await habitRow.getByLabel('事项名称').click({button:'right'});await expect(page.getByRole('button',{name:'删除本次事项引用',exact:true})).toHaveCount(0);await page.keyboard.press('Escape');
  await habitRow.getByRole('checkbox').click();await expect(habitRow.getByRole('checkbox')).toBeChecked();
  const habitTitle=habitRow.getByLabel('事项名称');await habitTitle.fill('');await habitTitle.press('Delete');await expect(page.locator('.task-reference')).toHaveCount(2);
  await expect(page.getByText('已恢复原标题；如需移除，请使用删除事项',{exact:true})).toHaveCount(0);
  const visibleIn=async(operation:'calendar'|'records',id:string)=>page.evaluate(async({operation,id})=>{const result=await window.aDesktop!.request<{data:{id:string}[]}>(operation,{limit:200});return result.data.some(t=>t.id===id);},{operation,id});
  await expect.poll(()=>visibleIn('calendar',habitId!)).toBe(false);await expect.poll(()=>visibleIn('records',habitId!)).toBe(false);
  await expect(page.getByRole('button',{name:'撤销',exact:true})).toHaveCount(0);
  await page.keyboard.press('Control+z');await expect(page.locator('.task-reference')).toHaveCount(3);
  await expect.poll(()=>visibleIn('calendar',habitId!)).toBe(true);
  await page.keyboard.press('Control+Shift+z');await expect(page.locator('.task-reference')).toHaveCount(2);
  await expect.poll(()=>visibleIn('records',habitId!)).toBe(false);
  await page.keyboard.press('Control+z');await expect(page.locator('.task-reference')).toHaveCount(3);
  await expect.poll(()=>visibleIn('records',habitId!)).toBe(true);
  await page.reload();await expect(page.locator('.task-reference')).toHaveCount(3);
  await expect(page.getByLabel('事项名称').first()).toHaveValue('恢复文字');await expect(page.locator('.task-reference').first().getByRole('checkbox')).toBeChecked();
  const checkbox=page.locator(`[data-task-id="${habitId}"] input[type=checkbox]`);await checkbox.focus();await checkbox.press('Delete');await expect(page.locator('.task-reference')).toHaveCount(2);await page.keyboard.press('Control+z');await expect(page.locator('.task-reference')).toHaveCount(3);
  await expect.poll(()=>visibleIn('records',habitId!)).toBe(true);
  await page.getByLabel('事项名称').last().press('Enter');const draft=page.getByLabel('新事项标题').last();await draft.fill('普通可删除');await draft.press('Tab');await expect(page.getByLabel('事项名称')).toHaveCount(4);
  const normalId=await page.getByLabel('事项名称').evaluateAll((els:HTMLTextAreaElement[])=>els.find(el=>el.value==='普通可删除')!.closest<HTMLElement>('[data-task-id]')!.dataset.taskId!);
  const normal=page.locator(`[data-task-id="${normalId}"]`);await expect(normal).not.toHaveClass(/is-habit/);const title=normal.getByLabel('事项名称');await title.fill('');await title.press('Backspace');await expect(normal).toHaveCount(0);await expect.poll(()=>visibleIn('records',normalId)).toBe(false);
  await page.keyboard.press('Control+z');await expect(page.locator(`[data-task-id="${normalId}"]`)).toBeVisible();
  await page.locator('.record-group').first().click({button:'right',position:{x:4,y:4}});await page.getByRole('button',{name:'切换为表格',exact:true}).click();
  await expect(page.locator('.group-task-table .row-drag')).toHaveCount(0);
  const habitTableRow=page.locator(`.title-cell[data-task-id="${habitId}"]`).locator('xpath=ancestor::tr');await expect(habitTableRow.locator('td').first()).toHaveCSS('background-color','rgb(245, 245, 245)');
  await habitTableRow.getByRole('checkbox').focus();await habitTableRow.getByRole('checkbox').press('Delete');await expect(page.locator(`.title-cell[data-task-id="${habitId}"]`)).toHaveCount(0);await page.keyboard.press('Control+z');await expect(page.locator(`.title-cell[data-task-id="${habitId}"]`)).toBeVisible();

 }finally{await app.close();}
});
