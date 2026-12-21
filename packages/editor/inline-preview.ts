/**
 * 行内格式的“编辑中预览”模型。
 *
 * 标准 Markdown 只承认成对的强调/删除线/高亮标记。用户输入 `==text` 或删掉
 * `==text==` 的一个闭合等号时，Lezer 不会产生 Highlight 节点，所以源码编辑器
 * 无法仅靠语法树继续显示格式。这里把光标所在行的原始文本再做一次轻量的
 * 缺口补全：只补全当前行尚未闭合的对称标记，不改变源文本，也不用于导出。
 *
 * 这个模块只处理显示层；完整 Markdown 的语义仍由 Lezer 解析器决定。调用方传入
 * 该行已识别的完整格式区间和需要避开的区域（代码、链接、转义等），结果中
 * suppress 表示某些由标准解析器按短标记解释、但在当前不完整输入下应按完整
 * 开标记呈现的节点。
 */
export type LiveInlineKind = 'bold' | 'italic' | 'strike' | 'highlight';

export interface ExistingInlineSpan {
  kind: LiveInlineKind;
  from: number;
  to: number;
  openFrom: number;
  openTo: number;
  closeFrom: number;
  closeTo: number;
}

export interface InlineMask {
  from: number;
  to: number;
}

export interface LiveInlineSpan {
  kinds: LiveInlineKind[];
  openFrom: number;
  openTo: number;
  from: number;
  to: number;
  closeFrom: number | null;
  closeTo: number | null;
}

export interface LiveInlineResult {
  spans: LiveInlineSpan[];
  suppress: ExistingInlineSpan[];
}

/** Lezer Markdown 节点名到显示格式的映射；供编辑器收集完整区间。 */
export const INLINE_FORMAT_NODE_KIND: Record<string, LiveInlineKind> = {
  StrongEmphasis: 'bold',
  Emphasis: 'italic',
  Strikethrough: 'strike',
  Highlight: 'highlight'
};
export const INLINE_FORMAT_NODE_MARK: Record<string, string> = {
  StrongEmphasis: 'EmphasisMark',
  Emphasis: 'EmphasisMark',
  Strikethrough: 'StrikethroughMark',
  Highlight: 'HighlightMark'
};
export const INLINE_FORMAT_KIND_NODE: Record<LiveInlineKind, string> = {
  bold: 'StrongEmphasis',
  italic: 'Emphasis',
  strike: 'Strikethrough',
  highlight: 'Highlight'
};
/** 这些节点内部不参与行内格式补全；完整语法节点由标准解析器负责。 */
export const INLINE_FORMAT_MASK_NODES = new Set([
  'InlineCode', 'CodeMark', 'FencedCode', 'CodeBlock', 'CodeText',
  'Link', 'Image', 'URL', 'Autolink', 'HTMLTag', 'HTMLBlock', 'Entity', 'Escape',
  'Subscript', 'Superscript', 'Table'
]);

interface Run { char: string; from: number; to: number; }

const MARKERS = new Set(['*', '_', '~', '=']);
const SPACE = /\s/u;
const PUNCTUATION = /[\p{P}\p{S}]/u;
const ASCII_WORD = /[\p{Script=Latin}\p{N}_]/u;

function isMasked(at: number, masks: readonly InlineMask[]): boolean {
  return masks.some(mask => at >= mask.from && at < mask.to);
}

function runsIn(text: string, masks: readonly InlineMask[]): Run[] {
  const runs: Run[] = [];
  for (let from = 0; from < text.length;) {
    if (!MARKERS.has(text[from]) || isMasked(from, masks)) { from++; continue; }
    let to = from + 1;
    while (to < text.length && text[to] === text[from] && !isMasked(to, masks)) to++;
    runs.push({ char: text[from], from, to });
    from = to;
  }
  return runs;
}

function isWhitespace(value: string): boolean {
  return SPACE.test(value);
}

function flanking(text: string, run: Run) {
  const before = run.from > 0 ? text[run.from - 1] : '';
  const after = run.to < text.length ? text[run.to] : '';
  const left = after !== '' && !isWhitespace(after) && (!PUNCTUATION.test(after) || before === '' || isWhitespace(before) || PUNCTUATION.test(before));
  const right = before !== '' && !isWhitespace(before) && (!PUNCTUATION.test(before) || after === '' || isWhitespace(after) || PUNCTUATION.test(after));
  return { before, after, left, right };
}

function stylesForRun(char: string, length: number): LiveInlineKind[] {
  if (char === '*' || char === '_') {
    if (length === 1) return ['italic'];
    if (length === 2) return ['bold'];
    return length > 2 ? ['bold', 'italic'] : [];
  }
  if (char === '~') return length === 2 ? ['strike'] : [];
  if (char === '=') return length === 2 ? ['highlight'] : [];
  return [];
}

function canOpen(run: Run, text: string): boolean {
  const { before, after, left, right } = flanking(text, run);
  if (run.char === '*') return left;
  if (run.char === '_') return left && (!right || before === '' || isWhitespace(before) || PUNCTUATION.test(before));
  if (run.char === '~') return left;
  // 完整语法允许 == 两侧留空格；但未闭合预览若也接受 `1 == 1`，会把比较运算
  // 误显示成高亮。这里只在标记后紧跟内容、且不是 `a==b` 这类 ASCII 词内运算时补全。
  if (run.char === '=') return after !== '' && !isWhitespace(after) && !(ASCII_WORD.test(before) && ASCII_WORD.test(after));
  return false;
}

function canClose(run: Run, text: string): boolean {
  const { before, after, left, right } = flanking(text, run);
  if (run.char === '=') return run.from > 0;
  if (run.char === '*') return right;
  if (run.char === '_') return right && (!left || after === '' || isWhitespace(after) || PUNCTUATION.test(after));
  if (run.char === '~') return right && run.from > 0 && before !== '';
  return false;
}

/** 一个区间是否被若干完整标记区间（联合）完全覆盖。 */
function covers(intervals: readonly [number, number][], from: number, to: number): boolean {
  let cursor = from;
  for (const [start, end] of intervals) {
    if (end <= cursor) continue;
    if (start > cursor) return false;
    cursor = Math.max(cursor, end);
    if (cursor >= to) return true;
  }
  return false;
}

export function findLiveInlineSpans(text: string, existing: readonly ExistingInlineSpan[], masks: readonly InlineMask[]): LiveInlineResult {
  const runs = runsIn(text, masks);
  const markerIntervals: [number, number][] = [];
  for (const span of existing) {
    markerIntervals.push([span.openFrom, span.openTo], [span.closeFrom, span.closeTo]);
  }
  markerIntervals.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const spans: LiveInlineSpan[] = [];
  const suppressed = new Set<ExistingInlineSpan>();

  for (const open of runs) {
    const kinds = stylesForRun(open.char, open.to - open.from);
    if (!kinds.length || !canOpen(open, text)) continue;
    // 已经被标准解析器完整认出的标记不重复补全；`**bold*` 这类只认出一部分的
    // 开标记仍要走补全，并替换掉解析器的短标记解释。
    if (covers(markerIntervals, open.from, open.to)) continue;
    const conflicting: ExistingInlineSpan[] = [];
    for (const span of existing) {
      if (open.from < span.openTo && open.to > span.openFrom) {
        conflicting.push(span);
        suppressed.add(span);
      }
    }
    const closer = runs.find(run => {
      if (run.char !== open.char || run.from < open.to) return false;
      if (!canClose(run, text)) return false;
      // 完整嵌套格式里的标记属于内层，不应被外层的缺口补全吃掉。
      if (existing.some(span => span.openFrom >= open.to && (
        (run.from < span.openTo && run.to > span.openFrom) ||
        (run.from < span.closeTo && run.to > span.closeFrom)
      ))) return false;
      // 已被标准解析器完整认出的闭合标记不是缺口语义的一部分。
      if (covers(markerIntervals, run.from, run.to) && !conflicting.some(span => span.closeFrom === run.from && span.closeTo === run.to)) return false;
      return true;
    });
    spans.push({
      kinds,
      openFrom: open.from,
      openTo: open.to,
      from: open.to,
      to: closer?.from ?? text.length,
      closeFrom: closer?.from ?? null,
      closeTo: closer?.to ?? null
    });
  }

  return { spans, suppress: [...suppressed] };
}
