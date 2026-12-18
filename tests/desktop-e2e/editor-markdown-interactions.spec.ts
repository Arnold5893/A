import { test, expect, type Locator } from '@playwright/test';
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
          doc: { toString(): string; length: number };
          selection: { main: { from: number; to: number; head: number } };
        };
        dispatch(spec: { changes?: { from: number; to: number; insert: string }; selection?: { anchor: number; head?: number } }): void;
        focus(): void;
      };
    };
  };
};

async function freshDocument() {
  const dir = await mkdtemp(join(tmpdir(), 'a-markdown-e2e-'));
  await writeFile(join(dir, 'config.json'), JSON.stringify({ serverUrl: 'http://localhost:3101' }));
  const app = await launchApp({ userData: dir });
  const page = await app.firstWindow();
  page.on('pageerror', error => console.log('PAGEERROR', error.message));
  await openLocalWorkspace(page);
  await page.getByRole('button', { name: 'Today', exact: true }).click();
  const body = page.getByLabel('文档正文');
  await body.waitFor();
  await page.keyboard.press('Control+n');
  await expect(page.getByLabel('文档标题')).toHaveValue('未命名');
  await body.click();
  return { dir, app, page, body };
}

async function closeDocument(ctx: Awaited<ReturnType<typeof freshDocument>>) {
  await ctx.app.close();
  await rm(ctx.dir, { recursive: true, force: true, maxRetries: 3 });
}

async function docText(body: Locator) {
  return body.evaluate(el => (el as CMElement).cmTile.root.view.state.doc.toString());
}

async function resetDoc(body: Locator, text: string, anchor = 0, head = anchor) {
  await body.evaluate((el, input) => {
    const view = (el as CMElement).cmTile.root.view;
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: input.text }, selection: { anchor: input.anchor, head: input.head } });
    view.focus();
  }, { text, anchor, head });
}

async function selection(body: Locator) {
  return body.evaluate(el => {
    const main = (el as CMElement).cmTile.root.view.state.selection.main;
    return { from: main.from, to: main.to, head: main.head };
  });
}

test('内联 Markdown、光标移动与列表/任务连续输入', async () => {
  const ctx = await freshDocument();
  try {
    const { page, body } = ctx;
    await resetDoc(body, 'x **bold** y');
    await expect(body.locator('.cm-md-strong')).toHaveCount(1);
    expect(await body.innerText()).toContain('bold');
    expect(await body.innerText()).not.toContain('**');

    await resetDoc(body, '**bold**', 8);
    await page.keyboard.press('ArrowLeft');
    await expect.poll(() => selection(body)).toEqual({ from: 6, to: 6, head: 6 });
    await page.keyboard.press('ArrowLeft');
    await expect.poll(() => selection(body)).toEqual({ from: 5, to: 5, head: 5 });

    await resetDoc(body, 'hello world', 6, 11);
    await page.keyboard.press('Control+b');
    await expect.poll(() => docText(body)).toBe('hello **world**');
    await page.keyboard.press('Control+b');
    await expect.poll(() => docText(body)).toBe('hello world');

    for (const source of ['**bold**', '*ital*', '~~del~~', '==hi==', '`code`', '[site](https://example.com)', '__bold__', '> [!💡] tip', '## Head', '1. item', '- [x] done']) {
      await resetDoc(body, '');
      await page.keyboard.type(source);
      await expect.poll(() => docText(body)).toBe(source);
    }

    await resetDoc(body, '- [ ] task', 0);
    await expect(page.locator('.cm-md-checkbox')).toHaveCount(1);
    await page.locator('.cm-md-checkbox').click();
    await expect.poll(() => docText(body)).toBe('- [x] task');

    await resetDoc(body, '');
    await page.keyboard.type('- item');
    await page.keyboard.press('Enter');
    await page.keyboard.type('next');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.keyboard.type('end');
    await expect.poll(() => docText(body)).toBe('- item\n- next\nend');

    await resetDoc(body, '');
    await page.keyboard.type('1. a');
    await page.keyboard.press('Enter');
    await page.keyboard.type('b');
    await expect.poll(() => docText(body)).toBe('1. a\n2. b');

    await resetDoc(body, '');
    await page.keyboard.type('> q');
    await page.keyboard.press('Enter');
    await page.keyboard.type('r');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.keyboard.type('out');
    await expect.poll(() => docText(body)).toBe('> q\n> r\nout');

    await resetDoc(body, '');
    await page.keyboard.type('- [ ] one');
    await page.keyboard.press('Enter');
    await page.keyboard.type('two');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.keyboard.type('back');
    await expect.poll(() => docText(body)).toBe('- [ ] one\n- [ ] two\nback');

    await resetDoc(body, '  - a', 5);
    await page.keyboard.press('Enter');
    await page.keyboard.type('b');
    await expect.poll(() => docText(body)).toBe('  - a\n  - b');
  } finally {
    await closeDocument(ctx);
  }
});

test('表格创建、单元格导航、右键菜单与多表格隔离', async () => {
  const ctx = await freshDocument();
  try {
    const { page, body } = ctx;
    await resetDoc(body, '');
    await page.keyboard.type('| A | B |');
    await page.keyboard.press('Enter');
    await page.keyboard.type('| --- | --- |');
    await page.keyboard.press('Enter');
    await expect(page.locator('.cm-md-table-widget')).toHaveCount(1);
    await page.keyboard.type('C');
    await page.keyboard.press('Tab');
    await page.keyboard.type('D');
    await expect.poll(() => docText(body)).toBe('| A | B |\n| --- | --- |\n| C | D |');

    const first = page.locator('.cm-md-table-cell').first();
    await first.click();
    await page.keyboard.type('XY');
    await expect.poll(() => docText(body)).toBe('| AXY | B |\n| --- | --- |\n| C | D |');
    await page.keyboard.press('Control+z');
    await expect.poll(() => docText(body)).toBe('| A | B |\n| --- | --- |\n| C | D |');
    await expect(page.locator('.cm-md-table-cell').first()).toBeFocused();
    await page.keyboard.press('Control+y');
    await expect.poll(() => docText(body)).toBe('| AXY | B |\n| --- | --- |\n| C | D |');

    // 表格位于文档末尾时，在单元格中间输入不应跳格。
    const endTable = '| A | B |\n| --- | --- |\n| C | D |';
    await resetDoc(body, endTable, endTable.length);
    await expect.poll(() => page.locator('.cm-md-table-cell').count()).toBe(4);
    // 右下角单元格按回车应退出表格到下面一行，而不是继续追加表格行。
    await page.locator('.cm-md-table-cell').last().click();
    await page.keyboard.press('Enter');
    await expect(page.locator('.cm-md-table-widget')).toHaveCount(1);
    await page.keyboard.type('after');
    await expect.poll(() => docText(body)).toBe('| A | B |\n| --- | --- |\n| C | D |\nafter');
    await expect(page.locator('.cm-content')).toBeFocused();

    await resetDoc(body, endTable, endTable.length);
    await expect.poll(() => page.locator('.cm-md-table-cell').count()).toBe(4);
    await page.locator('.cm-md-table-cell').first().click();
    await page.evaluate(() => {
      const cell = document.querySelector<HTMLElement>('.cm-md-table-cell')!;
      cell.focus();
      const range = document.createRange();
      range.setStart(cell.firstChild!, 0);
      range.collapse(true);
      const selection = window.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
    });
    await page.keyboard.type('XY');
    await expect.poll(() => docText(body)).toBe('| XYA | B |\n| --- | --- |\n| C | D |');
    await expect(page.locator('.cm-md-table-cell').first()).toBeFocused();

    // 单元格右键菜单不应出现会误伤文档的通用命令。
    const menu = page.locator('.editor-context-menu');
    await resetDoc(body, '| A | B |\n| --- | --- |\n| C | D |\n', 0);
    await page.locator('.cm-md-table-cell').first().click({ button: 'right' });
    await menu.waitFor();
    await expect(menu.getByRole('menuitem', { name: '表格', exact: true })).toHaveCount(1);
    await expect(menu.getByRole('menuitem', { name: '文本格式', exact: true })).toHaveCount(1);
    await expect(menu.getByRole('menuitem', { name: '段落设置', exact: true })).toHaveCount(0);
    await expect(menu.getByRole('menuitem', { name: '插入', exact: true })).toHaveCount(0);
    await expect(menu.getByRole('menuitem', { name: '删除当前行', exact: true })).toHaveCount(0);
    await menu.getByRole('menuitem', { name: '表格', exact: true }).hover();
    await page.getByRole('menu', { name: '表格', exact: true }).getByRole('menuitem', { name: '居中对齐', exact: true }).click();
    await expect.poll(() => docText(body)).toBe('| A | B |\n| :---: | --- |\n| C | D |\n');

    // 转义竖线在编辑后保留。
    await resetDoc(body, '| a \\| b | c |\n| --- | --- |\n| d | e |\n', 0);
    await page.locator('.cm-md-table-cell').first().click();
    await page.keyboard.type('X');
    await expect.poll(() => docText(body)).toBe('| a \\| bX | c |\n| --- | --- |\n| d | e |\n');

    // 同一文档中的两张表互不影响。
    const twoTables = '| A | B |\n| --- | --- |\n| C | D |\n\n| E | F |\n| --- | --- |\n| G | H |\n';
    await resetDoc(body, twoTables, 0);
    await expect(page.locator('.cm-md-table-widget')).toHaveCount(2);
    await page.locator('.cm-md-table-cell').last().click();
    await page.keyboard.type('X');
    await page.locator('.cm-md-table-cell').first().click();
    await page.keyboard.press('Home');
    await page.keyboard.type('Y');
    await expect.poll(() => docText(body)).toBe('| YA | B |\n| --- | --- |\n| C | D |\n\n| E | F |\n| --- | --- |\n| G | HX |\n');
  } finally {
    await closeDocument(ctx);
  }
});

test('标注、代码块、图片与查找替换', async () => {
  const ctx = await freshDocument();
  try {
    const { page, body } = ctx;
    const calloutDoc = '> [!💡] tip\n> line1\n> line2\n\nafter';
    await resetDoc(body, calloutDoc, calloutDoc.length);
    await expect(page.locator('.cm-md-callout-widget')).toHaveCount(1);
    const paragraphs = page.locator('.callout-body p');
    await expect(paragraphs).toHaveCount(2);
    await paragraphs.nth(1).click();
    await page.keyboard.type('X');
    await expect.poll(() => docText(body)).toBe('> [!💡] tip\n> line1\n> Xline2\n\nafter');

    const calloutIconDoc = '> [!💡] tip\n> body\n\nafter';
    await resetDoc(body, calloutIconDoc, calloutIconDoc.length);
    await page.locator('.callout-icon').click();
    await page.getByRole('button', { name: '使用图标 📌', exact: true }).click();
    await expect.poll(() => docText(body)).toContain('[!📌]');

    // 代码块显示为部件，点击后进入源码编辑，离开后重新渲染。
    const codeDoc = 'before\n\n```js\nconst x = 1\n```\n\nafter';
    await resetDoc(body, codeDoc, 0);
    await expect(page.locator('.cm-md-code-widget')).toHaveCount(1);
    await expect(page.locator('.cm-md-code-lang')).toHaveText('js');
    await page.locator('.cm-md-code-widget').click();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Home');
    await page.keyboard.type('let y = 2\n');
    await page.locator('.cm-line').filter({ hasText: 'before' }).click();
    await expect.poll(() => docText(body)).toContain('let y = 2\nconst x = 1');
    await expect(page.locator('.cm-md-code-widget')).toHaveCount(1);
    await expect(page.locator('.cm-md-code-widget')).toContainText('let y = 2');

    // 查找替换要同时更新可见编辑器与保存数据来源（不是只改隐藏的旧模型）。
    await resetDoc(body, 'hello hello', 0);
    await page.keyboard.press('Control+f');
    await page.getByLabel('在页面中查找').fill('hello');
    await expect(page.locator('.find-count')).toHaveText('1 / 2');
    await page.getByRole('button', { name: /显示替换/ }).click();
    await page.getByLabel('替换为').fill('HI');
    await page.getByRole('button', { name: '替换当前正文匹配' }).click();
    await expect.poll(() => docText(body)).toBe('HI hello');
    await page.getByRole('button', { name: /替换全部正文匹配/ }).click();
    await expect.poll(() => docText(body)).toBe('HI HI');
    await page.keyboard.press('Escape');

    // 行内格式内部的词也可以查找替换。
    await resetDoc(body, 'hello **world** end', 4);
    await page.keyboard.press('Control+f');
    await page.getByLabel('在页面中查找').fill('world');
    await expect(page.locator('.find-count')).toHaveText('1 / 1');
    await page.getByRole('button', { name: /显示替换/ }).click();
    await page.getByLabel('替换为').fill('team');
    await page.getByRole('button', { name: '替换当前正文匹配' }).click();
    await expect.poll(() => docText(body)).toBe('hello **team** end');
    await page.keyboard.press('Escape');

    // Ctrl+点击链接打开，而普通点击不跳转。
    await resetDoc(body, '[site](https://example.com)', 0);
    await page.evaluate(() => { (window as Window & { __opened?: string | null }).__opened = null; window.open = ((url: string) => { (window as Window & { __opened?: string | null }).__opened = url; return null; }) as typeof window.open; });
    await page.locator('.cm-md-link').first().click({ modifiers: ['Control'] });
    await expect.poll(() => page.evaluate(() => (window as Window & { __opened?: string | null }).__opened)).toBe('https://example.com');

    // 图片插入后渲染为部件，键盘缩放持久化 width 属性。
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACgAAAAeCAIAAADRv8uKAAAAK0lEQVR4nO3NMQ0AAAgDsElGClKQiAw4mvRvqudExGKxWCwWi8VisVj8N14ah+lqjfdamwAAAABJRU5ErkJggg==', 'base64');
    await resetDoc(body, '', 0);
    await page.locator('input[aria-label="选择图片"]').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: png });
    await expect(page.locator('.cm-md-image-frame')).toHaveCount(1);
    await page.locator('.cm-md-image-frame').click();
    await page.locator('.image-resize-handle').focus();
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => docText(body)).toContain('{width=');
  } finally {
    await closeDocument(ctx);
  }
});
