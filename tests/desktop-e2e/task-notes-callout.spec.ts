import { test, expect } from '@playwright/test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launchApp } from './launch';
import { openLocalWorkspace } from './auth';
import type { TaskDTO } from '../../packages/contracts/index.js';

test('任务说明中的标注按 Obsidian 类型/标题/正文渲染，并可切换类型', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'a-task-notes-callout-'));
  await writeFile(join(dir, 'config.json'), JSON.stringify({ serverUrl: 'http://localhost:3101' }));
  const app = await launchApp({ userData: dir });
  try {
    const page = await app.firstWindow();
    await openLocalWorkspace(page);
    const day = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit'
    }).format(new Date());
    const taskId = await page.evaluate(async input => {
      const task = (await window.aDesktop!.request<{ data: TaskDTO }>('createTask', {
        title: '标注验收', recordDate: input.day, directRecords: true
      })).data;
      await window.aDesktop!.request('updateTask', {
        id: task.id, expectedVersion: task.version, reflection: input.markdown
      });
      await window.aDesktop!.request('savePreference', { contextKey: 'records', dateFilter: { mode: 'all', unit: 'week', count: 1 } });
      return task.id;
    }, { day, markdown: '> [!tip]- 自定义标题\n> 正文\n' });
    await page.getByRole('button', { name: '总记录', exact: true }).first().click();
    const row = page.locator(`[data-record-row="${taskId}"]`);
    await row.hover();
    await row.getByRole('button', { name: '打开事项详情', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '事项详情', exact: true });
    const notes = dialog.getByRole('textbox', { name: '反思与记录', exact: true });
    await expect(notes).toBeVisible();

    const callout = notes.locator('.document-callout');
    await expect(callout).toHaveCount(1);
    await expect(callout).toHaveAttribute('data-callout', 'tip');
    await expect(callout.locator('.callout-title-input')).toHaveValue('自定义标题');
    await expect(callout.locator('.callout-content')).toContainText('正文');
    await expect(callout.locator('.callout-icon svg')).toHaveCount(1);
    await expect(callout.locator('.callout-icon-picker')).toHaveCount(0);
    await expect(callout).toHaveClass(/is-folded/);
    await expect(callout.locator('.callout-content')).toBeHidden();
    const fold = callout.locator('.callout-fold');
    await expect(fold).toHaveAttribute('aria-label', '展开标注');
    await fold.click();
    await expect(callout).not.toHaveClass(/is-folded/);
    await expect(callout.locator('.callout-content')).toBeVisible();

    await callout.locator('.callout-icon').click();
    await page.getByRole('menu', { name: '选择标注类型', exact: true }).getByRole('menuitem', { name: '使用类型 Warning', exact: true }).click();
    await expect(callout).toHaveAttribute('data-callout', 'warning');
    await expect.poll(async () => page.evaluate(async id => {
      return (await window.aDesktop!.request<{ data: TaskDTO }>('task', { id })).data.reflection ?? '';
    }, taskId)).toContain('> [!warning]+ 自定义标题');
  } finally {
    await app.close();
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  }
});
