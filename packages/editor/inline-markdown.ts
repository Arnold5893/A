/**
 * Inline Markdown 的无损输出：输入是纯文本和覆盖它的样式区间，输出是 Markdown 源文本。
 *
 * 这里不负责解析 Markdown，也不依赖 DOM/CodeMirror。重点是把“每个文本节点各自包一层标记”
 * 改成按样式区间嵌套输出，避免 `**a *b* c**` 被写成 `**a *****b***** c**` 这类歧义标记串。
 * 调用方可以用 starts/ends 把原选区映射到输出后的正文位置。
 */
export interface InlineStyleSpan {
  type: string;
  attrs?: Record<string, unknown>;
  from: number;
  to: number;
}

export interface SerializedInline {
  source: string;
  /** 每个原字符在输出中的起点（已跳过该字符前的开标记）。 */
  starts: number[];
  /** 每个原字符边界在输出中的终点（已跳过该字符后的闭标记）。 */
  ends: number[];
}

export type EscapeInlineChar = (char: string, index: number, text: string) => string;

interface Interval {
  id: number;
  from: number;
  to: number;
  type: string;
  attrs?: Record<string, unknown>;
  priority: number;
  open: string;
  close: string;
}

const PRIORITY: Record<string, number> = { link: 0, bold: 1, italic: 2, strike: 3, highlight: 4, code: 5 };
const MARK_ORDER = ['link', 'bold', 'italic', 'strike', 'highlight', 'code'];

const literalEscape: EscapeInlineChar = char => {
  // 纯文字里的 Markdown 语法字符都要转义；否则从树投影回文本时会重新变成结构。
  if ('\\`*_~=[]<>&!'.includes(char)) return '\\' + char;
  return char;
};

const markKey = (span: { type: string; attrs?: Record<string, unknown> }) => span.type + '\u0000' + JSON.stringify(span.attrs ?? {});

function codeFence(content: string): { open: string; close: string } {
  let longest = 0;
  for (const run of content.match(/`+/g) ?? []) longest = Math.max(longest, run.length);
  const fence = '`'.repeat(Math.max(1, longest + 1));
  const padded = content.startsWith('`') || content.endsWith('`') || content.startsWith(' ') || content.endsWith(' ');
  return padded ? { open: fence + ' ', close: ' ' + fence } : { open: fence, close: fence };
}

function markerFor(span: { type: string; attrs?: Record<string, unknown> }, text: string, italic: '*' | '_', bold: '**' | '__'): { open: string; close: string } | null {
  switch (span.type) {
    case 'bold': return { open: bold, close: bold };
    case 'italic': return { open: italic, close: italic };
    case 'strike': return { open: '~~', close: '~~' };
    case 'highlight': return { open: '==', close: '==' };
    case 'code': return codeFence(text);
    case 'link': {
      const href = typeof span.attrs?.href === 'string' ? span.attrs.href : '';
      return { open: '[', close: '](' + href + ')' };
    }
    default: return null;
  }
}

/** 统计每个区间覆盖的字符是否又被代码区间包含；代码里不能叠加其他行内标记。 */
function subtractCode(intervals: Interval[], text: string): Interval[] {
  const codes = intervals.filter(item => item.type === 'code');
  if (!codes.length) return intervals;
  const result: Interval[] = [];
  for (const item of intervals) {
    if (item.type === 'code') { result.push(item); continue; }
    const pieces: [number, number][] = [[item.from, item.to]];
    for (const code of codes) {
      const next: [number, number][] = [];
      for (const [from, to] of pieces) {
        if (to <= code.from || from >= code.to) { next.push([from, to]); continue; }
        if (from <= code.from && to >= code.to) { next.push([from, to]); continue; } // 外层标记包住代码
        if (from < code.from) next.push([from, Math.min(to, code.from)]);
        if (to > code.to) next.push([Math.max(from, code.to), to]);
      }
      pieces.splice(0, pieces.length, ...next);
    }
    for (const [from, to] of pieces) {
      if (to <= from) continue;
      const marker = markerFor(item, text.slice(from, to), '*', '**');
      if (marker) result.push({ ...item, from, to, ...marker });
    }
  }
  return result;
}

function coalesce(intervals: InlineStyleSpan[]): InlineStyleSpan[] {
  const grouped = new Map<string, InlineStyleSpan[]>();
  for (const span of intervals) {
    if (span.to <= span.from || !MARK_ORDER.includes(span.type)) continue;
    const key = markKey(span);
    const list = grouped.get(key);
    if (list) list.push(span);
    else grouped.set(key, [span]);
  }
  const result: InlineStyleSpan[] = [];
  for (const list of grouped.values()) {
    list.sort((a, b) => a.from - b.from || a.to - b.to);
    let current: InlineStyleSpan | null = null;
    for (const span of list) {
      if (current && span.from <= current.to) {
        current.to = Math.max(current.to, span.to);
        continue;
      }
      current = { ...span };
      result.push(current);
    }
  }
  return result;
}

export function serializeInlineMarkdown(text: string, styles: InlineStyleSpan[], options: { escape?: EscapeInlineChar; italic?: '*' | '_'; bold?: '**' | '__' } = {}): SerializedInline {
  const n = text.length;
  const italic = options.italic ?? '*';
  const bold = options.bold ?? '**';
  const escape = options.escape ?? literalEscape;
  const starts = new Array<number>(n);
  const ends = new Array<number>(n + 1);

  const raw = coalesce(styles.map(span => ({ ...span, from: Math.max(0, Math.min(n, span.from)), to: Math.max(0, Math.min(n, span.to)) })))
    .map((span, index): Interval => {
      const marker = markerFor(span, text.slice(span.from, span.to), italic, bold)!;
      return { id: index, ...span, priority: PRIORITY[span.type] ?? 99, ...marker };
    });
  const intervals = subtractCode(raw, text);

  const boundaries = [...new Set([0, n, ...intervals.flatMap(item => [item.from, item.to])])].sort((a, b) => a - b);
  const output: string[] = [];
  let length = 0;
  let active: Interval[] = [];
  const write = (value: string) => { output.push(value); length += value.length; };

  for (let boundaryIndex = 0; boundaryIndex < boundaries.length - 1; boundaryIndex++) {
    const from = boundaries[boundaryIndex];
    const to = boundaries[boundaryIndex + 1];
    if (to <= from) continue;
    const desired = intervals
      .filter(item => item.from <= from && item.to > from)
      .sort((a, b) => a.from - b.from || b.to - a.to || a.priority - b.priority || a.id - b.id);
    let common = 0;
    while (common < active.length && common < desired.length && active[common] === desired[common]) common++;
    for (let index = active.length - 1; index >= common; index--) write(active[index].close);
    for (let index = common; index < desired.length; index++) write(desired[index].open);
    active = desired;
    const inCode = active.some(item => item.type === 'code');
    for (let index = from; index < to; index++) {
      starts[index] = length;
      const char = text[index];
      write(inCode ? char : escape(char, index, text));
      ends[index + 1] = length;
    }
  }

  // 末尾没有字符时也要处理空区间：ends[0] 是空文本的合法终点。
  if (n === 0) ends[0] = 0;
  for (let index = active.length - 1; index >= 0; index--) write(active[index].close);
  // 没有落入任何区间的最后边界，也应在闭标记之前。
  return { source: output.join(''), starts, ends };
}

/** 给 `toText` 的文本节点使用：默认转义全部 Markdown 语法字符。 */
export const escapeInlineLiteral = literalEscape;
