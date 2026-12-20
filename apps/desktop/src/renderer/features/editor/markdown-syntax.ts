import { markdownLanguage } from '@codemirror/lang-markdown';
import type { DelimiterType, MarkdownExtension, MarkdownParser } from '@lezer/markdown';

/** `==高亮==`：Obsidian 的高亮语义，允许两侧留空格。 */
export const HighlightDelim: DelimiterType = { resolve: 'Highlight', mark: 'HighlightMark' };
export const HighlightSyntax: MarkdownExtension = {
  defineNodes: [{ name: 'Highlight' }, { name: 'HighlightMark' }],
  parseInline: [{
    name: 'Highlight',
    parse(cx, next, pos) {
      if (next !== 61 /* = */ || cx.char(pos + 1) !== 61 || cx.char(pos + 2) === 61) return -1;
      if (cx.char(pos - 1) === 61) return -1;
      return cx.addDelimiter(HighlightDelim, pos, pos + 2, true, true);
    },
    after: 'Emphasis'
  }]
};

/** 与编辑器 view 使用同一份语法：CommonMark + GFM + 项目高亮扩展。 */
export const inlineMarkdownParser = (markdownLanguage.parser as MarkdownParser).configure([HighlightSyntax]);
