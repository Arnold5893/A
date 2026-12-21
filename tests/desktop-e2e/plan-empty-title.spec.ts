import { test, expect, type Locator, type Page } from '@playwright/test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launchApp } from './launch';
import { openLocalWorkspace } from './auth';

type CMElement = HTMLElement & {
  cmTile: {
    root: {
      view: {
        state: {
          doc: {
            toString(): string;
            length: number;
            lines: number;
            line(n: number): { text: string; from: number; to: number };
            lineAt(pos: number): { text: string; from: number; to: number };
          };
          selection: { main: { from: number; to: number; head: number } };
        };
        dispatch(spec: unknown): void;
        focus(): void;
        coordsAtPos(pos: number): { left: number; right: number; top: number; bottom: number } | null;
      };
    };
  };
};

async function sourceText(body: Locator) {
  return body.evaluate(el => (el as CMElement).cmTile.root.view.state.doc.toString());
}

async function planDocumentId(page: Page) {
  return page.evaluate(async () => {
    const boot = await window.aDesktop!.request<{ data: import('../../packages/contracts/index.js').BootstrapDTO }>('bootstrap');
    return boot.data.nodes.find(node => node.planDate)!.id;
  });
}

async function readDraftSource(page: Page, id: string) {
  return page.evaluate(async documentId => {
    const found = await window.aDesktop!.draft.read(documentId);
    return found ? found.content.attrs?.markdownSource ?? 'stale' : null;
  }, id);
}

async function setupPlan(page: Page, extraEmptyLine: boolean) {
  await openLocalWorkspace(page);
  await page.getByRole('button', { name: 'Today', exact: true }).click();
  const body = page.getByLabel('文档正文');
  await body.waitFor();
  const editor = page.locator('.editor-shell .cm-content').first();
  await editor.click();
  const initial = await sourceText(body);
  const group = initial.match(/^::: plan[^\n]*/m)?.[0];
  expect(group).toBeTruthy();
  const lines = ['- [ ] 工作日报', '- [ ] 总结学到的技术', '- [ ] test'];
  if (extraEmptyLine) lines.push('- [ ] ');
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.insertText(`${group}\n${lines.join('\n')}\n:::\n`);
  await page.keyboard.press('ControlOrMeta+s');
  await expect.poll(async () => new Set((await sourceText(body)).match(/\^t=[\w-]+/g) ?? []).size).toBe(3);
  const id = await planDocumentId(page);
  await expect.poll(() => page.evaluate(async documentId => {
    const document = await window.aDesktop!.request<{ data: import('../../packages/contracts/index.js').DocumentDTO }>('document', { id: documentId });
    return document.data.tasks.length;
  }, id)).toBe(3);
  await expect(page.locator('.cm-plan-line .cm-md-checkbox')).toHaveCount(extraEmptyLine ? 4 : 3);
  return { body, id };
}

async function deleteTestTitle(page: Page, body: Locator) {
  const selected = await body.evaluate(el => {
    const view = (el as CMElement).cmTile.root.view;
    const doc = view.state.doc;
    for (let n = 1; n <= doc.lines; n++) {
      const line = doc.line(n);
      if (!/\btest\b/.test(line.text)) continue;
      const from = line.from + line.text.indexOf('test');
      view.dispatch({ selection: { anchor: from, head: from + 4 } });
      view.focus();
      return true;
    }
    return false;
  });
  expect(selected).toBe(true);
  await page.keyboard.press('Backspace');
}

async function focusBlankAnchoredTitle(body: Locator) {
  return body.evaluate(el => {
    const view = (el as CMElement).cmTile.root.view;
    const doc = view.state.doc;
    for (let n = 1; n <= doc.lines; n++) {
      const line = doc.line(n);
      if (!/^- \[ \]  \^t=/.test(line.text)) continue;
      const pos = line.from + line.text.indexOf('^t=') - 1;
      view.dispatch({ selection: { anchor: pos } });
      view.focus();
      return true;
    }
    return false;
  });
}

async function switchAwayAndBack(page: Page) {

  await page.getByRole('button', { name: '日历', exact: true }).click();
  await page.getByRole('button', { name: 'Today', exact: true }).click();
  const body = page.getByLabel('文档正文');
  await body.waitFor();
  return body;
}

async function readTaskTitles(page: Page, id: string) {
  return page.evaluate(async documentId => {
    const document = await window.aDesktop!.request<{ data: import('../../packages/contracts/index.js').DocumentDTO }>('document', { id: documentId });
    return document.data.tasks.map(task => task.title);
  }, id);
}

async function assertBlankTask(page: Page, body: Locator, id: string, checkboxes: number) {
  await expect.poll(async () => /^- \[ \]  \^t=/m.test(await sourceText(body))).toBe(true);
  await expect.poll(() => readDraftSource(page, id)).toBeNull();
  await page.waitForTimeout(120);
  await expect(page.locator('.draft-banner')).toHaveCount(0);
  await expect(page.locator('.cm-plan-line .cm-md-checkbox')).toHaveCount(checkboxes);
  expect((await body.innerText()).includes('^t=')).toBe(false);
  await expect(body.locator('.cm-plan-line').filter({ hasText: 'test' })).toHaveCount(0);
  const titles = await readTaskTitles(page, id);
  expect(titles).toHaveLength(3);
  expect(titles).toContain('');
  expect(titles).not.toContain('test');

  // 空标题行仍能正常点击/输入，而不是把光标锁在不可见的锚点内部。
  const target = await body.evaluate(el => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let node: Node | null;
    while ((node = walker.nextNode())) {
      const index = node.textContent?.indexOf('总结学到的技术') ?? -1;
      if (index < 0) continue;
      const range = document.createRange();
      range.setStart(node, index);
      range.setEnd(node, index + '总结学到的技术'.length);
      const box = range.getBoundingClientRect();
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    }
    return null;
  });
  expect(target).not.toBeNull();
  await page.mouse.click(target!.x, target!.y);
  await expect.poll(() => body.evaluate(el => {
    const view = (el as CMElement).cmTile.root.view;
    const selection = view.state.selection.main;
    return view.state.doc.lineAt(selection.from).text.includes('总结学到的技术');
  })).toBe(true);
}

test('清空计划事项标题后立即切页，空标题保持且任务库同步为空标题', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'a-plan-empty-title-'));
  await writeFile(join(dir, 'config.json'), JSON.stringify({ serverUrl: 'http://localhost:3101' }));
  const app = await launchApp({ userData: dir });
  try {
    const page = await app.firstWindow();
    const { body, id } = await setupPlan(page, false);
    await deleteTestTitle(page, body);
    const after = await switchAwayAndBack(page);
    await assertBlankTask(page, after, id, 3);
  } finally {
    await app.close();
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  }
});

test('清空计划事项标题并留下空复选框再切页，不产生幽灵草稿或裸露的任务锚点', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'a-plan-empty-title-'));
  await writeFile(join(dir, 'config.json'), JSON.stringify({ serverUrl: 'http://localhost:3101' }));
  const app = await launchApp({ userData: dir });
  try {
    const page = await app.firstWindow();
    const { body, id } = await setupPlan(page, true);
    await deleteTestTitle(page, body);
    await page.waitForTimeout(1200);
    // 自动保存把空标题写回任务库，并清掉空复选框造成的幽灵草稿。
    await expect.poll(async () => /^- \[ \]  \^t=/m.test(await sourceText(body))).toBe(true);
    await expect.poll(async () => (await readTaskTitles(page, id)).includes('')).toBe(true);
    await expect.poll(() => readDraftSource(page, id)).toBeNull();
    // 旧版本地 worker 不接受已有任务清空标题，会保留旧标题并显示保存失败横幅；当前版本不得出现该状态。
    await expect(page.locator('.draft-banner')).toHaveCount(0);
    await expect(page.locator('.save-state')).toHaveText('已保存');
    await expect(page.getByRole('status').filter({ hasText: '已恢复原标题' })).toHaveCount(0);
    const after = await switchAwayAndBack(page);
    await assertBlankTask(page, after, id, 4);

    // 空标题仍可重新输入，并作为标题修改写回任务库。
    expect(await focusBlankAnchoredTitle(after)).toBe(true);
    await page.keyboard.type('重新命名');
    await expect.poll(async () => /- \[ \] 重新命名 \^t=/.test(await sourceText(after))).toBe(true);
    await expect.poll(async () => (await readTaskTitles(page, id)).includes('重新命名')).toBe(true);
  } finally {
    await app.close();
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  }
});

test('从其它行点击计划完成框后按 Delete，只删标题首字而不合并上一行', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'a-plan-empty-title-'));
  await writeFile(join(dir, 'config.json'), JSON.stringify({ serverUrl: 'http://localhost:3101' }));
  const app = await launchApp({ userData: dir });
  try {
    const page = await app.firstWindow();
    const { body } = await setupPlan(page, false);
    const selected = await body.evaluate(el => {
      const view = (el as CMElement).cmTile.root.view;
      const doc = view.state.doc;
      for (let n = 1; n <= doc.lines; n++) {
        const line = doc.line(n);
        if (!line.text.includes('总结学到的技术')) continue;
        view.dispatch({ selection: { anchor: line.to } });
        view.focus();
        return true;
      }
      return false;
    });
    expect(selected).toBe(true);
    await body.locator('.cm-plan-line').filter({ hasText: 'test' }).last().locator('.cm-md-checkbox').click();
    await expect.poll(async () => body.evaluate(el => {
      const view = (el as CMElement).cmTile.root.view;
      return view.state.doc.lineAt(view.state.selection.main.from).text.includes('test');
    })).toBe(true);
    await page.keyboard.press('Delete');
    await expect.poll(async () => /- \[[ xX]\] est \^t=/.test(await sourceText(body))).toBe(true);
    const source = await sourceText(body);
    expect(source).toContain('- [ ] 总结学到的技术 ^t=');
    expect(source.split('\n').some(line => line.includes('总结学到的技术') && line.includes('est'))).toBe(false);
  } finally {
    await app.close();
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  }
});

test('删除任务前缀或合并任务行的直接编辑会被结构守卫拒绝', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'a-plan-empty-title-'));
  await writeFile(join(dir, 'config.json'), JSON.stringify({ serverUrl: 'http://localhost:3101' }));
  const app = await launchApp({ userData: dir });
  try {
    const page = await app.firstWindow();
    const { body } = await setupPlan(page, false);
    const before = await sourceText(body);
    const afterPrefixDeletion = await body.evaluate(el => {
      const view = (el as CMElement).cmTile.root.view;
      const doc = view.state.doc;
      for (let n = 1; n <= doc.lines; n++) {
        const line = doc.line(n);
        if (!line.text.includes('test') || !line.text.includes('^t=')) continue;
        const start = line.from + line.text.indexOf('- [ ]');
        view.dispatch({ changes: { from: start, to: start + 6, insert: '' } });
        return view.state.doc.toString();
      }
      return '';
    });
    expect(afterPrefixDeletion).toBe(before);
    const afterMerge = await body.evaluate(el => {
      const view = (el as CMElement).cmTile.root.view;
      const doc = view.state.doc;
      for (let n = 1; n < doc.lines; n++) {
        const line = doc.line(n);
        if (!line.text.includes('总结学到的技术')) continue;
        view.dispatch({ changes: { from: line.to, to: line.to + 1, insert: '' } });
        return view.state.doc.toString();
      }
      return '';
    });
    expect(afterMerge).toBe(before);
  } finally {
    await app.close();
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  }
});

test('点击计划事项复选框左侧再按 Delete，只删标题首字而不合并上一行', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'a-plan-empty-title-'));
  await writeFile(join(dir, 'config.json'), JSON.stringify({ serverUrl: 'http://localhost:3101' }));
  const app = await launchApp({ userData: dir });
  try {
    const page = await app.firstWindow();
    const { body } = await setupPlan(page, false);
    const testLine = body.locator('.cm-plan-line').filter({ hasText: 'test' }).last();
    const checkbox = (await testLine.locator('.cm-md-checkbox').boundingBox())!;
    await page.mouse.click(checkbox.x - 4, checkbox.y + checkbox.height / 2);
    await page.keyboard.press('Delete');
    await expect.poll(async () => /- \[ \] est \^t=/.test(await sourceText(body))).toBe(true);
    const source = await sourceText(body);
    expect(source).toContain('- [ ] 总结学到的技术 ^t=');
    expect(source.split('\n').some(line => line.includes('总结学到的技术') && line.includes('est'))).toBe(false);
    expect(source.match(/\^t=/g)).toHaveLength(3);

    // 键盘把光标放到整行行首后按 Delete，也按同一语义删除标题首字，而不是隐藏前缀。
    await page.keyboard.type('t');
    await expect.poll(async () => /- \[ \] test \^t=/.test(await sourceText(body))).toBe(true);
    const atLineStart = await body.evaluate(el => {
      const view = (el as CMElement).cmTile.root.view;
      const doc = view.state.doc;
      for (let n = 1; n <= doc.lines; n++) {
        const line = doc.line(n);
        if (!line.text.includes(' test ') || !line.text.includes('^t=')) continue;
        view.dispatch({ selection: { anchor: line.from } });
        view.focus();
        return true;
      }
      return false;
    });
    expect(atLineStart).toBe(true);
    await page.keyboard.press('Delete');
    await expect.poll(async () => /- \[ \] est \^t=/.test(await sourceText(body))).toBe(true);
  } finally {
    await app.close();
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  }
});
