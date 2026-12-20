import type { InlineStyleSpan } from '../../../../../../packages/editor/inline-markdown.js';
import { serializeInlineMarkdown, escapeInlineLiteral, type EscapeInlineChar } from '../../../../../../packages/editor/inline-markdown.js';
import { inlineMarkdownParser } from './markdown-syntax';

export type InlineMarkType = 'bold' | 'italic' | 'strike' | 'highlight' | 'code';

interface SyntaxNode {
  name: string;
  from: number;
  to: number;
  children: SyntaxNode[];
}

interface ParsedInlineSource {
  text: string;
  styles: InlineStyleSpan[];
  /** source 下标 → 去掉 Markdown 分隔符后的正文下标。 */
  mapping: Int32Array;
  /** 光标不能落进去的源码区间（URL、自动链接、转义序列等）。 */
  protectedRanges: [number, number][];
  supported: boolean;
}

const PAIR_MARKS: Record<string, InlineMarkType> = {
  StrongEmphasis: 'bold',
  Emphasis: 'italic',
  Strikethrough: 'strike',
  Highlight: 'highlight',
};

const PAIR_DELIMITERS: Record<string, string> = {
  bold: 'EmphasisMark',
  italic: 'EmphasisMark',
  strike: 'StrikethroughMark',
  highlight: 'HighlightMark',
};

function collectSyntax(source: string): SyntaxNode[] {
  const tree = inlineMarkdownParser.parse(source);
  const roots: SyntaxNode[] = [];
  const stack: SyntaxNode[] = [];
  tree.iterate({
    enter(node: { name: string; from: number; to: number }) {
      const current: SyntaxNode = { name: node.name, from: node.from, to: node.to, children: [] };
      if (stack.length) stack[stack.length - 1].children.push(current);
      else roots.push(current);
      stack.push(current);
    },
    leave() { stack.pop(); }
  });
  return roots;
}

/** 行内源文本 → 纯文本 + 样式区间，并留一张源下标到正文下标的映射。 */
export function parseInlineSource(source: string): ParsedInlineSource {
  const sourceLength = source.length;
  const roots = collectSyntax(source);
  const excluded: [number, number][] = [];
  const protectedRanges: [number, number][] = [];
  const sourceStyles: { type: string; attrs?: Record<string, unknown>; from: number; to: number }[] = [];
  let supported = true;
  const exclude = (from: number, to: number) => { if (to > from) excluded.push([from, to]); };
  const boundary = (node: SyntaxNode) => source.slice(node.from, node.to);

  const visit = (node: SyntaxNode) => {
    const pairType = PAIR_MARKS[node.name];
    if (pairType) {
      const markerName = PAIR_DELIMITERS[pairType];
      const markers = node.children.filter(child => child.name === markerName);
      const open = markers[0];
      const close = markers[markers.length - 1];
      if (!open || !close || open === close) { supported = false; return; }
      for (const marker of markers) exclude(marker.from, marker.to);
      sourceStyles.push({ type: pairType, from: open.to, to: close.from });
      node.children.forEach(visit);
      return;
    }
    if (node.name === 'InlineCode') {
      const markers = node.children.filter(child => child.name === 'CodeMark');
      const open = markers[0];
      const close = markers[markers.length - 1];
      if (!open || !close || open === close) { supported = false; return; }
      for (const marker of markers) exclude(marker.from, marker.to);
      sourceStyles.push({ type: 'code', from: open.to, to: close.from });
      return;
    }
    if (node.name === 'Link') {
      const marks = node.children.filter(child => child.name === 'LinkMark');
      const url = node.children.find(child => child.name === 'URL');
      const open = marks.find(child => boundary(child) === '[');
      const close = marks.find(child => boundary(child) === ']');
      if (!open || !close || !url) { supported = false; return; }
      for (const mark of marks) exclude(mark.from, mark.to);
      exclude(url.from, url.to);
      sourceStyles.push({ type: 'link', attrs: { href: boundary(url) }, from: open.to, to: close.from });
      node.children.forEach(child => { if (child.name !== 'URL' && child.name !== 'LinkMark') visit(child); });
      return;
    }
    if (node.name === 'Image' || node.name === 'HTMLTag') { supported = false; return; }
    if (node.name === 'Escape') {
      exclude(node.from, node.from + 1);
      protectedRanges.push([node.from, node.to]);
      return;
    }
    if (node.name === 'Autolink' || node.name === 'URL') {
      protectedRanges.push([node.from, node.to]);
      return;
    }
    node.children.forEach(visit);
  };
  roots.forEach(visit);

  const removed = new Uint8Array(sourceLength);
  for (const [from, to] of excluded) for (let index = Math.max(0, from); index < Math.min(sourceLength, to); index++) removed[index] = 1;
  const mapping = new Int32Array(sourceLength + 1);
  let text = '';
  for (let index = 0; index < sourceLength; index++) {
    mapping[index] = text.length;
    if (!removed[index]) text += source[index];
  }
  mapping[sourceLength] = text.length;
  const styles: InlineStyleSpan[] = [];
  for (const style of sourceStyles) {
    const from = mapping[Math.max(0, Math.min(sourceLength, style.from))];
    const to = mapping[Math.max(0, Math.min(sourceLength, style.to))];
    if (to > from) styles.push({ ...style, from, to });
  }
  return { text, styles, mapping, protectedRanges, supported };
}

function coalesceStyles(styles: InlineStyleSpan[]): InlineStyleSpan[] {
  const grouped = new Map<string, InlineStyleSpan[]>();
  for (const style of styles) {
    const key = style.type + ':' + JSON.stringify(style.attrs ?? {});
    const list = grouped.get(key);
    if (list) list.push(style);
    else grouped.set(key, [style]);
  }
  const result: InlineStyleSpan[] = [];
  for (const list of grouped.values()) {
    list.sort((a, b) => a.from - b.from || a.to - b.to);
    let current: InlineStyleSpan | null = null;
    for (const style of list) {
      if (current && style.from <= current.to) { current.to = Math.max(current.to, style.to); continue; }
      current = { ...style };
      result.push(current);
    }
  }
  return result;
}

function signature(style: { type: string; attrs?: Record<string, unknown> }): string {
  return style.type + (style.type === 'link' ? ':' + String(style.attrs?.href ?? '') : '');
}

function marksByChar(length: number, styles: InlineStyleSpan[]): Set<string>[] {
  const marks: Set<string>[] = Array.from({ length }, () => new Set());
  for (const style of styles) {
    const tag = signature(style);
    for (let index = Math.max(0, style.from); index < Math.min(length, style.to); index++) marks[index].add(tag);
  }
  return marks;
}

function sameStyles(expected: InlineStyleSpan[], parsed: ParsedInlineSource): boolean {
  if (parsed.text.length === 0) return expected.every(style => style.to <= style.from);
  const left = marksByChar(parsed.text.length, expected);
  const right = marksByChar(parsed.text.length, parsed.styles);
  for (let index = 0; index < left.length; index++) {
    if (left[index].size !== right[index].size) return false;
    for (const tag of left[index]) if (!right[index].has(tag)) return false;
  }
  return true;
}

const minimalEscape: EscapeInlineChar = (char, index, text) => {
  if (char === '\\') return '\\\\';
  if (char === '`') return '\\`';
  if (char === '<' && /^br\s*\/?>/i.test(text.slice(index + 1, index + 6))) return '\\<';
  return char;
};

const serializeVariants: { italic: '*' | '_'; bold: '**' | '__'; escape: EscapeInlineChar }[] = [
  { italic: '*', bold: '**', escape: minimalEscape },
  { italic: '_', bold: '**', escape: minimalEscape },
  { italic: '*', bold: '__', escape: minimalEscape },
  { italic: '_', bold: '__', escape: minimalEscape },
  { italic: '*', bold: '**', escape: escapeInlineLiteral },
  { italic: '_', bold: '**', escape: escapeInlineLiteral },
  { italic: '*', bold: '__', escape: escapeInlineLiteral },
  { italic: '_', bold: '__', escape: escapeInlineLiteral }
];

function contains(span: { from: number; to: number }, from: number, to: number): boolean {
  return span.from <= from && to <= span.to;
}

function overlaps(span: { from: number; to: number }, from: number, to: number): boolean {
  return span.from < to && span.to > from;
}

function coveredBy(styles: InlineStyleSpan[], type: string, from: number, to: number): boolean {
  for (let index = from; index < to; index++) {
    if (!styles.some(style => style.type === type && style.from <= index && style.to > index)) return false;
  }
  return true;
}

export interface InlineToggleResult {
  source: string;
  from: number;
  to: number;
}

const EMPTY_MARKERS: Record<InlineMarkType, string> = { bold: '**', italic: '*', strike: '~~', highlight: '==', code: '`' };

/**
 * 无选区时插入一对标记并把光标停在中间。光标落在已有标记、链接 URL、转义序列或代码内部时拒绝，
 * 因为在这些位置直接插字符会把已有语法撕开。
 */
export function insertEmptyInlineMark(source: string, offset: number, type: InlineMarkType): InlineToggleResult | null {
  if (offset < 0 || offset > source.length) return null;
  const parsed = parseInlineSource(source);
  if (!parsed.supported) return null;
  if (parsed.protectedRanges.some(([from, to]) => from < offset && offset < to)) return null;
  const plain = parsed.mapping[offset];
  if (parsed.styles.some(style => style.from <= plain && plain <= style.to)) return null;
  const marker = EMPTY_MARKERS[type];
  const markerChar = marker[0];
  if ('*_`=~'.includes(markerChar) && (source[offset - 1] === markerChar || source[offset] === markerChar)) return null;
  return {
    source: source.slice(0, offset) + marker + marker + source.slice(offset),
    from: offset + marker.length,
    to: offset + marker.length,
  };
}

/**
 * 在单行正文内容上切换一个行内标记。
 *
 * 命令不是“在选区两侧插两个字符”：它先把内容解析成样式区间，按选区修改区间，再重新序列化，
 * 并用同一棵 Lezer 语法树验证文本和样式。验证不通过就不改（返回 null），不会产出坏标记。
 */
export function toggleInlineMark(source: string, from: number, to: number, type: InlineMarkType): InlineToggleResult | null {
  const parsed = parseInlineSource(source);
  if (!parsed.supported || parsed.text.length === 0) return null;
  const startSource = Math.max(0, Math.min(source.length, Math.min(from, to)));
  const endSource = Math.max(0, Math.min(source.length, Math.max(from, to)));
  const plainFrom = parsed.mapping[startSource];
  const plainTo = parsed.mapping[endSource];
  if (plainFrom === plainTo) return null;

  let rangeFrom = plainFrom;
  let rangeTo = plainTo;
  while (rangeFrom < rangeTo && /\s/.test(parsed.text[rangeFrom])) rangeFrom++;
  while (rangeTo > rangeFrom && /\s/.test(parsed.text[rangeTo - 1])) rangeTo--;
  if (rangeFrom === rangeTo) return null;

  const covered = coveredBy(parsed.styles, type, rangeFrom, rangeTo);
  for (const style of parsed.styles) {
    if (style.type === 'link' || style.type === 'code') {
      if (!overlaps(style, rangeFrom, rangeTo)) continue;
      if (style.type === 'code' && type !== 'code' && contains(style, rangeFrom, rangeTo)) return null;
      if (!contains(style, rangeFrom, rangeTo) && !contains({ ...style, from: rangeFrom, to: rangeTo }, style.from, style.to)) return null;
    }
    if (type === 'code' && style.type !== 'code' && overlaps(style, rangeFrom, rangeTo)) {
      if (style.type === 'link' && contains(style, rangeFrom, rangeTo)) continue;
      if (!contains(style, rangeFrom, rangeTo) && !contains({ ...style, from: rangeFrom, to: rangeTo }, style.from, style.to)) return null;
    }
  }
  if (type === 'code' && !covered && parsed.styles.some(style => style.type !== 'code' && overlaps(style, rangeFrom, rangeTo) && !contains(style, rangeFrom, rangeTo))) return null;

  const nextStyles: InlineStyleSpan[] = [];
  if (covered) {
    for (const style of parsed.styles) {
      if (style.type !== type) { nextStyles.push(style); continue; }
      if (style.to <= rangeFrom || style.from >= rangeTo) nextStyles.push(style);
      else {
        if (style.from < rangeFrom) nextStyles.push({ ...style, to: rangeFrom });
        if (style.to > rangeTo) nextStyles.push({ ...style, from: rangeTo });
      }
    }
  } else {
    nextStyles.push(...parsed.styles, { type, from: rangeFrom, to: rangeTo });
  }
  const expected = coalesceStyles(nextStyles);

  for (const variant of serializeVariants) {
    const candidate = serializeInlineMarkdown(parsed.text, expected, variant);
    const parsedCandidate = parseInlineSource(candidate.source);
    if (!parsedCandidate.supported || parsedCandidate.text !== parsed.text || !sameStyles(expected, parsedCandidate)) continue;
    let selectionFrom: number;
    let selectionTo: number;
    if (plainFrom === plainTo) selectionFrom = selectionTo = candidate.starts[plainFrom] ?? candidate.ends[plainFrom] ?? candidate.source.length;
    else {
      selectionFrom = candidate.starts[plainFrom] ?? candidate.ends[plainFrom] ?? candidate.source.length;
      selectionTo = candidate.ends[plainTo] ?? candidate.starts[plainTo] ?? candidate.source.length;
    }
    return { source: candidate.source, from: selectionFrom, to: selectionTo };
  }
  return null;
}
