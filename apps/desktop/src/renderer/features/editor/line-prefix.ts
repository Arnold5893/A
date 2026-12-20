export type ListKind = 'bullet' | 'ordered' | 'task';

export interface LinePrefix {
  /** 行首缩进结束位置。 */
  indentEnd: number;
  /** 引用前缀后的位置。 */
  quoteEnd: number;
  quoted: boolean;
  list: { kind: ListKind; from: number; markerFrom: number; markerTo: number } | null;
  heading: { level: number; from: number; hashFrom: number; hashEnd: number; spaceEnd: number } | null;
  /** 引用、列表和标题前缀之后的内容起点。 */
  contentStart: number;
  /** 没有标题时，列表/标题命令插入标记的位置（保留缩进）。 */
  insertAt: number;
}

const QUOTE = /^[ \t]*>[ \t]?/;
const LIST = /^([ \t]*)([-*+]|\d{1,9}[.)])([ \t]+)(?:\[([ xX])\]([ \t]+))?/;
const HEADING = /^([ \t]*)(#{1,6})([ \t]+)/;

export function parseLinePrefix(text: string): LinePrefix {
  const indentEnd = /^[ \t]*/.exec(text)![0].length;
  let quoted = false;
  let quoteEnd = indentEnd;
  while (true) {
    const match = QUOTE.exec(text.slice(quoteEnd));
    if (!match) break;
    quoted = true;
    quoteEnd += match[0].length;
  }
  const listMatch = LIST.exec(text.slice(quoteEnd));
  let list: LinePrefix['list'] = null;
  let afterList = quoteEnd;
  if (listMatch) {
    const kind: ListKind = listMatch[4] !== undefined ? 'task' : /^\d/.test(listMatch[2]) ? 'ordered' : 'bullet';
    const markerFrom = quoteEnd + listMatch[1].length;
    afterList = quoteEnd + listMatch[0].length;
    list = { kind, from: quoteEnd, markerFrom, markerTo: afterList };
  }
  const headingMatch = HEADING.exec(text.slice(afterList));
  let heading: LinePrefix['heading'] = null;
  let contentStart = afterList;
  if (headingMatch) {
    const indent = headingMatch[1].length;
    const hashFrom = afterList + indent;
    const hashEnd = hashFrom + headingMatch[2].length;
    const spaceEnd = afterList + headingMatch[0].length;
    heading = { level: headingMatch[2].length, from: afterList, hashFrom, hashEnd, spaceEnd };
    contentStart = spaceEnd;
  }
  const leadingAfterList = /^[ \t]*/.exec(text.slice(afterList))?.[0].length ?? 0;
  return {
    indentEnd,
    quoteEnd,
    quoted,
    list,
    heading,
    contentStart,
    insertAt: heading ? heading.hashFrom : afterList + leadingAfterList,
  };
}

export function toggleHeadingPrefix(text: string, level: number): string {
  const prefix = parseLinePrefix(text);
  if (prefix.heading) {
    if (prefix.heading.level === level) return text.slice(0, prefix.heading.hashFrom) + text.slice(prefix.heading.spaceEnd);
    return text.slice(0, prefix.heading.hashFrom) + '#'.repeat(level) + text.slice(prefix.heading.hashEnd);
  }
  const hashes = '#'.repeat(level) + ' ';
  const at = prefix.insertAt;
  return text.slice(0, at) + hashes + text.slice(at);
}

export function toggleListPrefix(text: string, kind: ListKind, orderedNumber = 1): string {
  const prefix = parseLinePrefix(text);
  const marker = kind === 'task' ? '- [ ] ' : kind === 'ordered' ? `${orderedNumber}. ` : '- ';
  if (prefix.list) {
    if (prefix.list.kind === kind) return text.slice(0, prefix.list.markerFrom) + text.slice(prefix.list.markerTo);
    return text.slice(0, prefix.list.markerFrom) + marker + text.slice(prefix.list.markerTo);
  }
  const at = prefix.insertAt;
  return text.slice(0, at) + marker + text.slice(at);
}

/** 移除最外层引用前缀；缩进保留。 */
export function removeQuotePrefix(text: string): string {
  const indent = /^[ \t]*/.exec(text)![0];
  const match = /^[ \t]*>[ \t]?/.exec(text);
  return match ? indent + text.slice(match[0].length) : text;
}

/** 在行首加一层引用前缀，保留已有缩进。 */
export function addQuotePrefix(text: string): string {
  if (/^[ \t]*>/.test(text)) return text;
  return '> ' + text;
}

export function clearBlockPrefix(text: string): string {
  const prefix = parseLinePrefix(text);
  let result = text;
  if (prefix.heading) result = result.slice(0, prefix.heading.hashFrom) + result.slice(prefix.heading.spaceEnd);
  if (prefix.list) result = result.slice(0, prefix.list.markerFrom) + result.slice(prefix.list.markerTo);
  result = result.replace(/^([ \t]*)(?:>[ \t]?)+/, '$1');
  return result;
}

/** 把整行替换收敛成最小前缀修改，避免块前缀命令把光标/选区随整行重建而跳走。 */
export function linePrefixChange(oldText: string, newText: string): { from: number; to: number; insert: string } | null {
  if (oldText === newText) return null;
  let prefix = 0;
  while (prefix < oldText.length && prefix < newText.length && oldText[prefix] === newText[prefix]) prefix++;
  let suffix = 0;
  while (suffix < oldText.length - prefix && suffix < newText.length - prefix && oldText[oldText.length - 1 - suffix] === newText[newText.length - 1 - suffix]) suffix++;
  return { from: prefix, to: oldText.length - suffix, insert: newText.slice(prefix, newText.length - suffix) };
}
