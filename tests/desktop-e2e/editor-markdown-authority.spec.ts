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
          doc: { toString(): string; length: number };
          selection: { main: { from: number; to: number; head: number } };
        };
        dispatch(spec: unknown): void;
        focus(): void;
        coordsAtPos(pos: number): { left: number; right: number; top: number; bottom: number } | null;
      };
    };
  };
};

type AppContext = { dir: string; app: Awaited<ReturnType<typeof launchApp>>; page: Page; body: Locator };

async function launchDocument(): Promise<AppContext> {
  const dir = await mkdtemp(join(tmpdir(), 'a-markdown-authority-'));
  await writeFile(join(dir, 'config.json'), JSON.stringify({ serverUrl: 'http://localhost:3101' }));
  const app = await launchApp({ userData: dir });
  const page = await app.firstWindow();
  await openLocalWorkspace(page);
  await page.getByRole('button', { name: 'Today', exact: true }).click();
  const body = page.getByLabel('文档正文');
  await body.waitFor();
  await page.keyboard.press('Control+n');
  await expect(page.getByLabel('文档标题')).toHaveValue('未命名');
  await body.click();
  return { dir, app, page, body };
}

async function closeDocument(context: AppContext) {
  await context.app.close();
  await rm(context.dir, { recursive: true, force: true, maxRetries: 3 });
}

async function docText(body: Locator) {
  return body.evaluate(el => (el as CMElement).cmTile.root.view.state.doc.toString());
}

async function resetDoc(body: Locator, text: string, anchor = text.length, head = anchor) {
  await body.evaluate((el, input) => {
    const view = (el as CMElement).cmTile.root.view;
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: input.text }, selection: { anchor: input.anchor, head: input.head } });
    view.focus();
  }, { text, anchor, head });
}

async function setTitle(page: Page, title: string) {
  await page.getByLabel('文档标题').fill(title);
  await page.getByLabel('文档标题').press('Enter');
  await expect.poll(() => page.evaluate(async value => {
    const boot = (await window.aDesktop!.request<{ data: import('../../packages/contracts/index.js').BootstrapDTO }>('bootstrap')).data;
    return boot.nodes.some(node => node.kind === 'document' && node.title === value);
  }, title)).toBe(true);
}

async function titleDocumentId(page: Page, title: string) {
  return page.evaluate(async value => {
    const boot = (await window.aDesktop!.request<{ data: import('../../packages/contracts/index.js').BootstrapDTO }>('bootstrap')).data;
    return boot.nodes.find(node => node.kind === 'document' && node.title === value)?.id ?? null;
  }, title);
}

async function waitForServerSource(page: Page, id: string, expected: string) {
  await expect.poll(() => page.evaluate(async ({ id: documentId }) => {
    const doc = (await window.aDesktop!.request<{ data: import('../../packages/contracts/index.js').DocumentDTO }>('document', { id: documentId })).data;
    return doc.content.attrs?.markdownSource ?? null;
  }, { id })).toBe(expected);
}

test('源文本经保存和重载保持原样，不再从树投影重建', async () => {
  const context = await launchDocument();
  try {
    const { page, body } = context;
    const title = '源文本保存验收';
    await setTitle(page, title);
    const id = await titleDocumentId(page, title);
    expect(id).toBeTruthy();
    const source = ['a = b', '**a *b* c**', '***粗斜体***', '==高亮== 与 a==b', '1 == 1', 'a <br/> b'].join('\n\n');
    await resetDoc(body, source);
    await page.keyboard.press('Control+s');
    await waitForServerSource(page, id!, source);

    await page.reload();
    await page.getByRole('button', { name: 'Today', exact: true }).waitFor();
    await page.keyboard.press('Control+k');
    await page.getByRole('button', { name: title, exact: true }).click();
    const reopened = page.getByLabel('文档正文');
    await reopened.waitFor();
    expect(await docText(reopened)).toBe(source);
  } finally {
    await closeDocument(context);
  }
});

test('行内命令按语义切换，不产生交叉标记，引用内多行粘贴留在块内', async () => {
  const context = await launchDocument();
  try {
    const { app, page, body } = context;
    await resetDoc(body, 'a **b** c', 0, 9);
    await page.keyboard.press('Control+b');
    await expect.poll(() => docText(body)).toBe('**a b c**');

    await resetDoc(body, '**bold**', 2, 5);
    await page.keyboard.press('Control+b');
    await expect.poll(() => docText(body)).toBe('bol**d**');

    await resetDoc(body, 'one\n\ntwo', 0, 8);
    await page.keyboard.press('Control+b');
    await expect.poll(() => docText(body)).toBe('**one**\n\n**two**');

    await resetDoc(body, 'hello', 5);
    await page.keyboard.press('Control+b');
    await page.keyboard.type('XX');
    await expect.poll(() => docText(body)).toBe('hello**XX**');

    await resetDoc(body, '**a** b', 7);
    await page.keyboard.press('Control+b');
    await page.keyboard.type('X');
    await expect.poll(() => docText(body)).toBe('**a** b**X**');

    await resetDoc(body, '`code`', 2, 4);
    await page.keyboard.press('Control+b');
    await expect.poll(() => docText(body)).toBe('`code`');

    await resetDoc(body, 'hello world', 0, 5);
    await page.keyboard.press('Control+Shift+h');
    await expect.poll(() => docText(body)).toBe('==hello== world');
    await page.keyboard.press('Control+z');
    await expect.poll(() => docText(body)).toBe('hello world');
    await page.keyboard.press('Control+y');
    await expect.poll(() => docText(body)).toBe('==hello== world');

    // 在列表项上设置标题时保留列表标记（与 Obsidian 的 `- # 项目` 一致）。
    await resetDoc(body, '- 项目', 0, 4);
    const line = body.locator('.cm-line').filter({ hasText: '项目' }).last();
    const lineBox = (await line.boundingBox())!;
    await page.mouse.click(lineBox.x + 20, lineBox.y + lineBox.height / 2, { button: 'right' });
    await page.getByRole('menuitem', { name: '段落设置', exact: true }).hover();
    await page.getByRole('menu', { name: '段落设置', exact: true }).getByRole('menuitem', { name: '2级标题', exact: true }).click();
    await expect.poll(() => docText(body)).toBe('- ## 项目');

    // 空白行上直接执行列表/标题/引用命令，光标必须落进新前缀之后，随后输入才能生效。
    for (const [command, expected] of [
      ['无序列表', '- 项'],
      ['有序列表', '1. 项'],
      ['任务列表', '- [ ] 项'],
      ['2级标题', '## 项'],
      ['引用', '> 项']
    ] as const) {
      await resetDoc(body, '', 0);
      const blank = body.locator('.cm-line').last();
      const box = (await blank.boundingBox())!;
      await page.mouse.click(box.x + 20, box.y + box.height / 2, { button: 'right' });
      await page.getByRole('menuitem', { name: '段落设置', exact: true }).hover();
      await page.getByRole('menu', { name: '段落设置', exact: true }).getByRole('menuitem', { name: command, exact: true }).click();
      await page.keyboard.type('项');
      await expect.poll(() => docText(body)).toBe(expected);
    }

    const clipboardBefore = await app.evaluate(({ clipboard }) => clipboard.readText());
    try {
      await resetDoc(body, '> 引用', 4);
      await app.evaluate(({ clipboard }) => clipboard.writeText('第一行\n第二行\n第三行'));
      await page.keyboard.press('Control+v');
      await expect.poll(() => docText(body)).toBe('> 引用第一行\n> 第二行\n> 第三行');
    } finally {
      await app.evaluate(({ clipboard }, text) => clipboard.writeText(text), clipboardBefore);
    }
  } finally {
    await closeDocument(context);
  }
});

test('表格间隙可以点击定位，插入的表格与相邻表格保持块边界', async () => {
  const context = await launchDocument();
  try {
    const { page, body } = context;
    const table1 = '| A | B |\n| --- | --- |\n| C | D |';
    const table2 = '| E | F |\n| --- | --- |\n| G | H |';
    const source = `${table1}\n\n\n${table2}\n`;
    const at = source.indexOf('\n\n\n') + 2;
    const coords = await body.evaluate((el, input) => {
      const view = (el as CMElement).cmTile.root.view;
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: input.text }, selection: { anchor: input.at, head: input.at } });
      return view.coordsAtPos(input.at);
    }, { text: source, at });
    expect(coords).not.toBeNull();
    await page.mouse.click(coords!.left + 2, (coords!.top + coords!.bottom) / 2);
    await expect.poll(() => body.evaluate(el => (el as CMElement).cmTile.root.view.state.selection.main.from)).toBe(at);
    await page.mouse.click(coords!.left + 2, (coords!.top + coords!.bottom) / 2, { button: 'right' });
    await page.getByRole('menuitem', { name: '插入', exact: true }).hover();
    await page.getByRole('menuitem', { name: '表格', exact: true }).click();
    await expect.poll(() => docText(body)).toBe(`${table1}\n\n|  |  |\n| --- | --- |\n|  |  |\n\n${table2}\n`);

    // 表格单元格里的格式切换也复用同一套语义切换，而不是原始字符拼接。
    await resetDoc(body, '| **bold** | x |\n| --- | --- |\n| y | z |\n');
    const cell = body.locator('.cm-md-table-cell').first();
    await cell.click();
    await cell.evaluate(el => {
      el.focus();
      const range = document.createRange();
      range.setStart(el.firstChild!, 3);
      range.setEnd(el.firstChild!, 5);
      const selection = window.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
    });
    await page.keyboard.press('Control+b');
    await expect.poll(() => docText(body)).toBe('| **b**ol**d** | x |\n| --- | --- |\n| y | z |\n');
  } finally {
    await closeDocument(context);
  }
});

test('计划标题以任务库为准，外部改标题后正文保存不写回旧标题', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'a-plan-title-authority-'));
  await writeFile(join(dir, 'config.json'), JSON.stringify({ serverUrl: 'http://localhost:3101' }));
  const app = await launchApp({ userData: dir });
  try {
    const page = await app.firstWindow();
    await openLocalWorkspace(page);
    await page.getByRole('button', { name: 'Today', exact: true }).click();
    const body = page.getByLabel('文档正文');
    await body.waitFor();
    const first = await page.evaluate(async () => {
      const boot = (await window.aDesktop!.request<{ data: import('../../packages/contracts/index.js').BootstrapDTO }>('bootstrap')).data;
      const id = boot.nodes.find(node => node.planDate)!.id;
      const doc = (await window.aDesktop!.request<{ data: import('../../packages/contracts/index.js').DocumentDTO }>('document', { id })).data;
      return { documentId: id, task: doc.tasks[0] };
    });

    await body.evaluate((el, input) => {
      const view = (el as CMElement).cmTile.root.view;
      const source = view.state.doc.toString();
      const index = source.indexOf(input.title);
      if (index >= 0) view.dispatch({ changes: { from: index, to: index + input.title.length, insert: '由源文本改标题' } });
    }, { title: first.task.title });
    await page.keyboard.press('Control+s');
    await expect.poll(() => page.evaluate(async id => (await window.aDesktop!.request<{ data: import('../../packages/contracts/index.js').TaskDTO }>('task', { id })).data.title, first.task.id)).toBe('由源文本改标题');

    const current = await page.evaluate(async id => (await window.aDesktop!.request<{ data: import('../../packages/contracts/index.js').TaskDTO }>('task', { id })).data, first.task.id);
    await page.evaluate(async ({ id, version }) => {
      await window.aDesktop!.request('updateTask', { id, expectedVersion: version, title: '外部视图改标题', clientMutationId: crypto.randomUUID() });
    }, { id: first.task.id, version: current.version });

    // 这个外部修改没有经过当前页面的查询缓存；正文保存必须自己回到刚返回的任务库标题，
    // 既不能写回旧标题，也不能把旧标题缓存留到下一次保存。
    await body.click();
    await page.keyboard.press('Control+End');
    await page.keyboard.type('正文补充');
    await page.keyboard.press('Control+s');
    await expect.poll(() => page.evaluate(async id => (await window.aDesktop!.request<{ data: import('../../packages/contracts/index.js').TaskDTO }>('task', { id })).data.title, first.task.id)).toBe('外部视图改标题');
    await expect.poll(() => docText(body)).toContain('外部视图改标题');

    await page.reload();
    await page.getByRole('button', { name: 'Today', exact: true }).waitFor();
    const reopened = page.getByLabel('文档正文');
    await reopened.waitFor();
    expect(await docText(reopened)).toContain('外部视图改标题');
    expect(await docText(reopened)).toContain('正文补充');
  } finally {
    await app.close();
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  }
});
