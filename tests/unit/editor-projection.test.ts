import { describe, expect, it } from 'vitest';
import { fromText, toText } from '../../packages/editor/project.js';
import type { EditorNode } from '../../packages/contracts/index.js';

const MARK_ORDER = ['link', 'bold', 'italic', 'strike', 'code', 'highlight'];
const TRANSIENT = new Set(['draftTitle', 'draftVersion', 'convertedTaskIds', 'nodeId']);

/** 规范化：去掉编辑期标识，按固定顺序排列 mark，避免比较结果依赖序列化细节。 */
function normalize(node: EditorNode): EditorNode {
  const attrs = Object.fromEntries(Object.entries(node.attrs ?? {}).filter(([key, value]) => !TRANSIENT.has(key) && value !== undefined).sort(([a], [b]) => a.localeCompare(b)));
  const marks = node.marks?.length ? [...node.marks].sort((a, b) => MARK_ORDER.indexOf(a.type) - MARK_ORDER.indexOf(b.type)) : undefined;
  const content = node.content?.map(normalize);
  const merged: EditorNode[] = [];
  for (const child of content ?? []) {
    const previous = merged.at(-1);
    // 相邻同格式文本在解析时天然会合并，比较时按同一规则归一。
    if (previous?.type === 'text' && child.type === 'text' && JSON.stringify(previous.marks ?? []) === JSON.stringify(child.marks ?? [])) previous.text = (previous.text ?? '') + (child.text ?? '');
    else merged.push({ ...child });
  }
  return {
    type: node.type,
    ...(Object.keys(attrs).length ? { attrs } : {}),
    ...(node.text !== undefined ? { text: node.text } : {}),
    ...(marks ? { marks } : {}),
    ...(node.content ? { content: merged } : {})
  };
}

const doc = (...content: EditorNode[]): EditorNode => ({ type: 'doc', content });
const text = (value: string, ...marks: string[]): EditorNode => ({ type: 'text', text: value, ...(marks.length ? { marks: marks.map(type => ({ type })) } : {}) });
const paragraph = (...content: EditorNode[]): EditorNode => ({ type: 'paragraph', ...(content.length ? { content } : {}) });

describe('编辑器文本投影', () => {
  it('全部节点类型无损往返', () => {
    const source = doc(
      { type: 'heading', attrs: { level: 2 }, content: [text('标题 '), text('斜体', 'italic'), text(' 与 '), text('高亮', 'highlight')] },
      paragraph(text('粗体', 'bold'), text('、'), text('删除线', 'strike'), text('、'), text('行内码', 'code'), text('、'), { type: 'text', text: '链接', marks: [{ type: 'link', attrs: { href: 'https://example.com/a?b=1' } }] }, text('，还有 '), { type: 'hardBreak' }, text('换行后的文字')),
      paragraph(text('- 这行看着像列表但只是正文')),
      paragraph(text('**原样星号** 与 == 单个等号 与 <br> 字面量'), text('含竖线 | 与反斜杠 \\ 的文字')),
      paragraph(),
      { type: 'blockquote', content: [paragraph(text('引用第一段')), paragraph(text('引用第二段'))] },
      { type: 'callout', attrs: { type: 'tip' }, content: [paragraph(text('标注内容'))] },
      { type: 'codeBlock', attrs: { language: 'ts' }, content: [{ type: 'text', text: 'const a = 1;\nconst b = 2;' }] },
      { type: 'horizontalRule' },
      { type: 'bulletList', content: [{ type: 'listItem', content: [paragraph(text('第一项'))] }, { type: 'listItem', content: [paragraph(text('第二项')), paragraph(text('第二项的第二段'))] }] },
      { type: 'orderedList', attrs: { start: 3 }, content: [{ type: 'listItem', content: [paragraph(text('第三'))] }, { type: 'listItem', content: [paragraph(text('第四'))] }] },
      { type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: true, taskId: '2d0a3c4e-1111-4222-8333-944455556666' }, content: [paragraph(text('已完成的待办'))] }, { type: 'taskItem', attrs: { checked: false }, content: [paragraph(text('未完成的待办'))] }] },
      {
        type: 'table',
        content: [
          { type: 'tableRow', content: [{ type: 'tableHeader', content: [paragraph(text('列一'))] }, { type: 'tableHeader', content: [paragraph(text('列二'))] }] },
          { type: 'tableRow', content: [{ type: 'tableCell', content: [paragraph(text('含 | 竖线'))] }, { type: 'tableCell', content: [paragraph(text('两段')), paragraph(text('单元格'))] }] }
        ]
      },
      { type: 'image', attrs: { src: 'a-file:///img/1.png', alt: '示意图 [1]', width: 320 } },
      { type: 'image', attrs: { src: 'a-file:///img/2.png', alt: '' } },
      { type: 'childDocument', attrs: { documentId: '11111111-1111-4111-8111-111111111111' } },
      { type: 'habitDefinitionReference', attrs: { habitId: 'h-1' } },
      { type: 'calendarView', attrs: { viewKey: 'calendar-1' } },
      { type: 'recordView', attrs: { viewKey: 'records-1' } },
      { type: 'documentCollection', attrs: { parentId: 'p-1', presentation: 'gallery' } },
      {
        type: 'recordGroup',
        attrs: { groupId: 'g-1', presentation: 'table', tableFields: ['estimatedMinutes', 'actualSeconds'], tableSizing: { title: 240 }, tableOrder: ['title'], borderColor: '#dedede' },
        content: [
          { type: 'taskReference', attrs: { taskId: 't-1' } },
          { type: 'taskReference', attrs: { taskId: 't-2' } }
        ]
      },
      {
        type: 'columns',
        content: [
          { type: 'column', attrs: { width: 6 }, content: [paragraph(text('左栏'))] },
          { type: 'column', attrs: { width: 6 }, content: [paragraph(text('右栏')), { type: 'bulletList', content: [{ type: 'listItem', content: [paragraph(text('栏内列表'))] }] }] }
        ]
      }
    );

    const projected = toText(source);
    const restored = fromText(projected);
    expect(restored.content!.map(normalize)).toEqual(source.content!.map(normalize));
  });

  it('空文档往返为一个空段落', () => {
    expect(fromText(toText(doc(paragraph()))).content).toEqual([{ type: 'paragraph' }]);
  });

  it('缩进续行不会把普通条目误判为待办', () => {
    const source = doc({ type: 'bulletList', content: [{ type: 'listItem', content: [paragraph(text('条目')), paragraph(text('[ ] 不是复选框'))] }] });
    expect(fromText(toText(source)).content!.map(normalize)).toEqual(source.content!.map(normalize));
  });

  it('行首块标记会转义，正文不会被读成结构', () => {
    for (const value of ['# 不是标题', '> 不是引用', '- 不是列表', '1. 不是有序列表', '---', '| 不是表格', '::: plan groupId=x', '```', '![不是图片](x)']) {
      const source = doc(paragraph(text(value)));
      expect(fromText(toText(source)).content!.map(normalize)).toEqual(source.content!.map(normalize));
    }
  });

  it('下划线的斜体与粗体写法与星号等价', () => {
    const restored = fromText('_斜体_ 与 __粗体__ 以及 foo_bar_baz');
    expect(restored.content![0].content).toEqual([
      { type: 'text', text: '斜体', marks: [{ type: 'italic' }] },
      { type: 'text', text: ' 与 ' },
      { type: 'text', text: '粗体', marks: [{ type: 'bold' }] },
      { type: 'text', text: ' 以及 foo_bar_baz' }
    ]);
  });

  it('计划框内事项按标题投影，并与数据库标题和解', () => {
    const source = doc({
      type: 'recordGroup',
      attrs: { groupId: 'g-1', presentation: 'todo' },
      content: [
        { type: 'taskReference', attrs: { taskId: 't-1' } },
        { type: 'taskReference', attrs: { taskId: 't-2', draftTitle: '新事项', draftVersion: null } }
      ]
    });
    const tasks: Record<string, string> = { 't-1': '已有事项' };
    const projected = toText(source, { taskTitle: id => tasks[id] });
    expect(projected).toBe('::: plan groupId=g-1 presentation=todo\n- [ ] 已有事项 ^t=t-1\n- [ ] 新事项 ^t=t-2\n:::');
    const restored = fromText(projected, { previous: source, taskTitle: id => tasks[id], taskVersion: id => (id === 't-1' ? 1 : undefined) });
    expect(restored.content![0].content!.map(normalize)).toEqual(source.content![0].content!.map(normalize));
    expect(restored.content![0].content![0].attrs).not.toHaveProperty('draftTitle');
  });

  it('已删除事项的引用在带标题解析投影时隐藏，不暴露内部 ^t= 锚点', () => {
    const source = doc({
      type: 'recordGroup',
      attrs: { groupId: 'g-1', presentation: 'todo' },
      content: [
        { type: 'taskReference', attrs: { taskId: 't-keep' } },
        { type: 'taskReference', attrs: { taskId: 't-deleted' } }
      ]
    });
    const projected = toText(source, { taskTitle: id => (id === 't-keep' ? '保留事项' : undefined) });
    expect(projected).toBe('::: plan groupId=g-1 presentation=todo\n- [ ] 保留事项 ^t=t-keep\n:::');
  });

  it('改过标题的已有事项带版本号成为草稿，新写的事项行沿用上次的身份', () => {
    const edited = fromText('::: plan groupId=g-1\n- [ ] 改成这个 ^t=t-1\n:::', { taskTitle: () => '已有事项', taskVersion: () => 3 });
    expect(edited.content![0].content![0].attrs).toMatchObject({ taskId: 't-1', draftTitle: '改成这个', draftVersion: 3 });

    const first = fromText('::: plan groupId=g-1\n- [ ] 新事项\n:::', { previous: doc() });
    const taskId = String(first.content![0].content![0].attrs!.taskId);
    const second = fromText('::: plan groupId=g-1\n- [ ] 新事项改了\n:::', { previous: first, taskTitle: () => undefined });
    expect(second.content![0].content![0].attrs!.taskId).toBe(taskId);
    expect(second.content![0].content![0].attrs!.draftTitle).toBe('新事项改了');
  });

  it('表格的空数据行不会被当成对齐分隔行吃掉，对齐与竖线转义保持', () => {
    const source = '| A | B | C |\n| :--- | :---: | ---: |\n|  |  |  |\n| x | y | z |';
    const restored = fromText(source);
    expect(restored.content![0].content).toHaveLength(3);
    expect(toText(restored)).toBe(source);
    const piped = fromText('| 列 |\n| --- |\n| a \\| b |');
    expect(piped.content![0].content![1].content![0].content![0].content![0].text).toBe('a | b');
    expect(toText(piped)).toBe('| 列 |\n| --- |\n| a \\| b |');
  });
});
