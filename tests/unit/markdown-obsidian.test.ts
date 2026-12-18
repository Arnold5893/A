import { describe, expect, it } from 'vitest';
import type { EditorNode } from '../../packages/contracts/index.js';
import { fromText, toText } from '../../packages/editor/project.js';
import { convertMarkdown } from '../../packages/editor/parse-markdown.js';
import { documentMarkdown } from '../../packages/editor/export-markdown.js';

const image = (attrs: { src: string; alt: string; title: string; width: number }): EditorNode => ({ type: 'doc', content: [{ type: 'image', attrs }] });
const src = 'data:image/png;base64,AAAA';

describe('Obsidian 基础 Markdown 对齐', () => {
  it('图片的 title 与 width 在文本投影和 Markdown 导入导出中往返保留', () => {
    const source = image({ src, alt: '示意[1]', title: '图"一"', width: 320 });
    const projected = toText(source);
    expect(projected).toContain('![示意\\[1\\]](' + src + ' "图\\"一\\""){width=320}');
    expect(fromText(projected)).toEqual(source);
    const markdown = documentMarkdown(source, new Map());
    expect(markdown).toContain('title="图&quot;一&quot;"');
    expect(convertMarkdown(markdown).content).toEqual(source);
  });

  it('以 *斜体* 开头的段落不会被转义成普通星号，而以 * 开头的列表仍会保留语义', () => {
    const paragraph: EditorNode = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '粗体', marks: [{ type: 'bold' }] }, { type: 'text', text: '、' }, { type: 'text', text: '斜体', marks: [{ type: 'italic' }] }] }] };
    expect(fromText(toText(paragraph))).toEqual(paragraph);
    const literal: EditorNode = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '* 不是列表' }] }] };
    expect(fromText(toText(literal))).toEqual(literal);
  });

  it('高亮文本里包含 == 时导出的转义写法仍能被重新解析为高亮', () => {
    const source: EditorNode = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'a==b', marks: [{ type: 'highlight' }] }] }] };
    const markdown = documentMarkdown(source, new Map());
    expect(markdown).toBe('==a\\=\\=b==\n\n');
    expect(convertMarkdown(markdown).content).toEqual(source);
  });

  it('正文中的普通 ==高亮== 与代码里的 == 区分处理', () => {
    const converted = convertMarkdown('前 ==重点== 后 `==不是高亮==`');
    const paragraph = converted.content.content!.find(node => node.type === 'paragraph')!;
    const text = paragraph.content!;
    expect(text.some(node => node.marks?.some(mark => mark.type === 'highlight') && node.text === '重点')).toBe(true);
    expect(text.some(node => node.marks?.some(mark => mark.type === 'code') && node.text === '==不是高亮==')).toBe(true);
  });
});