import { describe, expect, it } from 'vitest';
import { inlineMarkdownParser } from '../../apps/desktop/src/renderer/features/editor/markdown-syntax.js';
import {
  findLiveInlineSpans,
  INLINE_FORMAT_MASK_NODES,
  INLINE_FORMAT_NODE_KIND,
  INLINE_FORMAT_NODE_MARK,
  type ExistingInlineSpan,
  type InlineMask
} from '../../packages/editor/inline-preview.js';

function parserState(text: string) {
  const existing: ExistingInlineSpan[] = [];
  const masks: InlineMask[] = [];
  inlineMarkdownParser.parse(text).iterate({
    enter(node) {
      if (INLINE_FORMAT_MASK_NODES.has(node.name)) {
        if (node.to > node.from) masks.push({ from: node.from, to: node.to });
        return false;
      }
      const kind = INLINE_FORMAT_NODE_KIND[node.name];
      if (!kind) return undefined;
      const markerName = INLINE_FORMAT_NODE_MARK[node.name];
      const first = node.node.firstChild;
      const last = node.node.lastChild;
      if (first && last && first.name === markerName && last.name === markerName) {
        existing.push({
          kind,
          from: node.from,
          to: node.to,
          openFrom: first.from,
          openTo: first.to,
          closeFrom: last.from,
          closeTo: last.to
        });
      }
      return undefined;
    }
  });
  return { existing, masks };
}

function live(text: string) {
  const { existing, masks } = parserState(text);
  return findLiveInlineSpans(text, existing, masks);
}

describe('行内格式编辑中预览', () => {
  it('未闭合和部分闭合的高亮都补全，完整高亮不重复补全', () => {
    expect(live('==test')).toEqual({
      spans: [{ kinds: ['highlight'], openFrom: 0, openTo: 2, from: 2, to: 6, closeFrom: null, closeTo: null }],
      suppress: []
    });
    expect(live('==test=')).toEqual({
      spans: [{ kinds: ['highlight'], openFrom: 0, openTo: 2, from: 2, to: 6, closeFrom: 6, closeTo: 7 }],
      suppress: []
    });
    expect(live('==test==').spans).toEqual([]);
  });

  it('不把比较运算和 ASCII 词内等号当作未闭合高亮', () => {
    expect(live('1 == 1').spans).toEqual([]);
    expect(live('a==b').spans).toEqual([]);
    expect(live('== 高亮').spans).toEqual([]);
    expect(live('==高亮==').spans).toEqual([]);
    expect(live('foo==高亮').spans[0]).toMatchObject({ kinds: ['highlight'], from: 5, to: 7 });
  });

  it('未闭合和部分闭合的粗体/斜体仍保留开标记样式，并替换解析器的短标记解释', () => {
    expect(live('**bold').spans).toEqual([
      { kinds: ['bold'], openFrom: 0, openTo: 2, from: 2, to: 6, closeFrom: null, closeTo: null }
    ]);
    expect(live('**bold**').spans).toEqual([]);
    const partialBold = live('**bold*');
    expect(partialBold.spans).toEqual([
      { kinds: ['bold'], openFrom: 0, openTo: 2, from: 2, to: 6, closeFrom: 6, closeTo: 7 }
    ]);
    expect(partialBold.suppress).toMatchObject([{ kind: 'italic', from: 1, to: 7 }]);
    expect(live('***both**').spans[0]).toMatchObject({ kinds: ['bold', 'italic'], openFrom: 0, openTo: 3, from: 3, to: 7 });
    expect(live('***both**').suppress).toMatchObject([{ kind: 'bold', from: 1, to: 9 }]);
    expect(live('__bold_').spans[0]).toMatchObject({ kinds: ['bold'], from: 2, to: 6 });
    expect(live('__bold_').suppress).toMatchObject([{ kind: 'italic', from: 1, to: 7 }]);
  });

  it('删除线沿用同样的开标记和部分闭合规则', () => {
    expect(live('~~strike').spans[0]).toMatchObject({ kinds: ['strike'], openFrom: 0, openTo: 2, from: 2, to: 8 });
    expect(live('~~strike~').spans[0]).toMatchObject({ kinds: ['strike'], from: 2, to: 8, closeFrom: 8, closeTo: 9 });
    expect(live('~~strike~~').spans).toEqual([]);
  });

  it('完整嵌套格式不被外层缺口补全吞掉或误当成闭合', () => {
    const result = live('**bold *it* still');
    expect(result.spans).toEqual([
      { kinds: ['bold'], openFrom: 0, openTo: 2, from: 2, to: 17, closeFrom: null, closeTo: null }
    ]);
    expect(result.suppress).toEqual([]);
    const bothOpen = live('**bold *it');
    expect(bothOpen.spans.map(span => span.kinds)).toEqual([['bold'], ['italic']]);
  });

  it('代码区间和完整高亮标记不参与补全', () => {
    expect(live('`**x`').spans).toEqual([]);
    expect(live('a `**x` b').spans).toEqual([]);
    expect(live('a==b').spans).toEqual([]);
  });
});
