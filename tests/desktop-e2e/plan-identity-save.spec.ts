import { test, expect } from '@playwright/test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launchApp } from './launch';
import { openLocalWorkspace } from './auth';

test('同名计划保存后仍可独立勾选，正文待办不关联，撤销不残留身份', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'a-plan-save-'));
  const app = await launchApp({ userData: dir });
  try {
    const page = await app.firstWindow();
    await openLocalWorkspace(page);
    await page.getByRole('button', { name: 'Today', exact: true }).click();
    const editor = page.locator('.editor-shell .cm-content').first();
    await editor.click();
    const text = () => editor.evaluate(el => {
      const content = el as HTMLElement & { cmTile: { root: { view: { state: { doc: { toString(): string } } } } } };
      return content.cmTile.root.view.state.doc.toString();
    });
    const initial = await text();
    const group = initial.match(/^::: plan[^\n]*/m)?.[0];
    expect(group).toBeTruthy();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.insertText(`- [ ] 同名\n\n${group}\n- [ ] 同名\n- [ ] 同名\n:::\n`);
    const boxes = editor.locator('.cm-plan-line .cm-md-checkbox');
    const first = await boxes.first().elementHandle();
    await page.keyboard.press('ControlOrMeta+s');
    await expect.poll(async () => new Set((await text()).match(/\^t=[\w-]+/g)).size).toBe(2);
    expect((await text()).split('\n')[0]).toBe('- [ ] 同名');
    await expect(boxes.first()).toBeEnabled();
    expect(await first.evaluate(el => el.isConnected)).toBe(true);
    await page.keyboard.press('ControlOrMeta+z');
    expect(await text()).toBe(initial);
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await boxes.first().click();
    await expect(boxes.first()).toBeChecked();
    await expect(boxes.nth(1)).not.toBeChecked();
  } finally {
    await app.close();
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  }
});
