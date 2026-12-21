import { describe, expect, it } from 'vitest';
import { ChangeSet } from '@codemirror/state';
import { EditorState } from '@codemirror/state';
import { fromText, planTaskLineInfo, planTaskSourceLine, toText, markdownSourceOf, withMarkdownSource, withoutMarkdownSource, reconcilePlanTaskTitles } from '../../packages/editor/project.js';
import { insertEmptyInlineMark, parseInlineSource, toggleInlineMark } from '../../apps/desktop/src/renderer/features/editor/inline-commands.js';
import { planInlineFormat } from '../../apps/desktop/src/renderer/features/editor/inline-format-plan.js';

describe('源文本投影与语义化行内命令', () => {
  it('嵌套格式写回后保持 Markdown 源文本不变，不再拆成多个独立标记串', () => {
    for (const source of ['**a *b* c**', '***粗斜体***', 'a = b', '1 == 1', 'a==b', '**`code`**']) {
      expect(toText(fromText(source))).toBe(source);
    }
    expect(toText(fromText('**a *b* c**'))).toBe('**a *b* c**');
  });

  it('格式切换依据选区语义：被已有粗体完整覆盖时去掉粗体，混合选区时合并为一段粗体', () => {
    expect(toggleInlineMark('**bold**', 2, 5, 'bold')).toEqual({ source: 'bol**d**', from: 0, to: 3 });
    expect(toggleInlineMark('**bold**', 3, 5, 'bold')).toEqual({ source: '**b**ol**d**', from: 5, to: 7 });
    expect(toggleInlineMark('**bold**', 0, 8, 'bold')).toEqual({ source: 'bold', from: 0, to: 4 });
    expect(toggleInlineMark('a **b** c', 0, 9, 'bold')).toEqual({ source: '**a b c**', from: 2, to: 7 });
    expect(toggleInlineMark('hello world', 0, 5, 'highlight')).toEqual({ source: '==hello== world', from: 2, to: 7 });
  });

  it('不把强调标记插进代码或链接内部，验证失败时拒绝修改', () => {
    expect(toggleInlineMark('`code`', 2, 4, 'bold')).toBeNull();
    const parsed = parseInlineSource('**a *b* c**');
    expect(parsed.text).toBe('a b c');
    expect(parsed.styles).toEqual([
      { type: 'bold', from: 0, to: 5 },
      { type: 'italic', from: 2, to: 3 },
    ]);
  });

  it('空选区可在纯文本处插入标记对，但不会插入已有标记内部或 URL 中', () => {
    expect(insertEmptyInlineMark('hello', 5, 'bold')).toEqual({ source: 'hello****', from: 7, to: 7 });
    expect(insertEmptyInlineMark('**a** b', 7, 'bold')).toEqual({ source: '**a** b****', from: 9, to: 9 });
    expect(insertEmptyInlineMark('`code`', 3, 'bold')).toBeNull();
    expect(insertEmptyInlineMark('see https://example.com', 10, 'bold')).toBeNull();
  });

  it('跨段落选区按每个文本行独立切换，不生成跨空行的无效标记', () => {
    const state = EditorState.create({ doc: 'one\n\ntwo', selection: { anchor: 0, head: 8 } });
    const plan = planInlineFormat(state, 'bold');
    expect(plan).not.toBeNull();
    const next = ChangeSet.of(plan!.changes, state.doc.length).apply(state.doc).toString();
    expect(next).toBe('**one**\n\n**two**');
    expect(state.doc.toString()).toBe('one\n\ntwo');
  });

  it('清空标题后仍能识别复选框，标题同步不会把复选框替换成正文', () => {
    expect(planTaskSourceLine('- [ ]  ^t=id')).toMatchObject({ taskId: 'id', title: '', checked: false });
    expect(planTaskSourceLine('- [x]  ^t=id')).toMatchObject({ taskId: 'id', title: '', checked: true });
    expect(reconcilePlanTaskTitles('::: plan groupId=g\n- [ ]  ^t=id\n:::', new Map([['id', 'test']])))
      .toBe('::: plan groupId=g\n- [ ] test ^t=id\n:::');
    expect(reconcilePlanTaskTitles('::: plan groupId=g\n- [x] ^t=id\n:::', new Map([['id', '已有']])))
      .toBe('::: plan groupId=g\n- [x] 已有 ^t=id\n:::');
    // 旧版本已经写坏的缺复选框任务行，在标题缓存同步时自愈。
    expect(reconcilePlanTaskTitles('::: plan groupId=g\n- test  ^t=id\n:::', new Map([['id', 'test']])))
      .toBe('::: plan groupId=g\n- [ ] test ^t=id\n:::');
    // 空的事项行没有待保存标题，不能一直把草稿判定为未保存。
    expect(planTaskLineInfo('- [ ] ')).toMatchObject({ taskId: null, title: '', hasCheckbox: true });
    expect(planTaskLineInfo('- [ ]  ^t=id')).toMatchObject({ taskId: 'id', title: '', hasCheckbox: true });
    expect(planTaskLineInfo('- [ ] 新事项')).toMatchObject({ taskId: null, title: '新事项' });
  });

  it('已有事项清空标题会生成带版本的标题草稿，投影保留空标题而不是回填旧标题', () => {
    const context = { taskTitle: () => 'test', taskVersion: () => 2 };
    const content = fromText('::: plan groupId=g\n- [ ]  ^t=id\n:::', context);
    const reference = content.content![0].content![0];
    expect(reference.attrs).toMatchObject({ taskId: 'id', draftTitle: '', draftVersion: 2 });
    expect(toText(content, context)).toBe('::: plan groupId=g\n- [ ]  ^t=id\n:::');
    const unchanged = fromText('::: plan groupId=g\n- [ ] test ^t=id\n:::', context);
    expect(unchanged.content![0].content![0].attrs?.draftTitle).toBeUndefined();
  });

  it('源文本权威属性只随 content 持久化，服务端结构化修改可以显式失效它', () => {
    const content = fromText('a = b');
    const withSource = withMarkdownSource(content, 'a = b');
    expect(markdownSourceOf(withSource)).toBe('a = b');
    expect(markdownSourceOf(withoutMarkdownSource(withSource))).toBeNull();
    const plan = fromText('::: plan groupId=g\n- [ ] 旧标题 ^t=abc\n:::');
    const updated = reconcilePlanTaskTitles(toText(plan), new Map([['abc', '新标题']]));
    expect(updated).toContain('- [ ] 新标题 ^t=abc');
  });
});
