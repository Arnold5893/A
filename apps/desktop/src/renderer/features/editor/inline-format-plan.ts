import type { EditorState } from '@codemirror/state';
import { toggleInlineMark, type InlineMarkType } from './inline-commands';

export interface InlineFormatChange {
  from: number;
  to: number;
  insert: string;
}

export interface InlineFormatPlan {
  changes: InlineFormatChange[];
  selection: { anchor: number; head: number };
}

/** 去掉引用、列表、任务框、标题等块前缀，返回这一行的行内内容起点。 */
export function inlineContentStart(text: string): number {
  let offset = 0;
  for (;;) {
    const rest = text.slice(offset);
    const quote = /^[ \t]*>[ \t]?/.exec(rest);
    if (quote) { offset += quote[0].length; continue; }
    const list = /^[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]+(?:\[[ xX]\][ \t]+)?/.exec(rest);
    if (list) { offset += list[0].length; continue; }
    const heading = /^[ \t]*#{1,6}[ \t]+/.exec(rest);
    if (heading) { offset += heading[0].length; continue; }
    break;
  }
  return offset;
}

/**
 * 计算一次行内格式切换的文本修改与选区。
 *
 * 只处理主选区，并且只修改被选区覆盖的行内内容；块前缀、代码块、计划框等由调用方拦截。
 * 如果某一行包含表格/HTML 等格式化层无法安全表达的语法，`toggleInlineMark` 会返回 null，
 * 该行保持原样，而不是把标记拼到错误的位置。
 */
export function planInlineFormat(state: EditorState, type: InlineMarkType): InlineFormatPlan | null {
  const selection = state.selection.main;
  if (selection.empty) return null;
  const doc = state.doc;
  const firstLine = doc.lineAt(selection.from).number;
  const lastLine = doc.lineAt(selection.to).number;
  const operations: { from: number; to: number; insert: string; localFrom: number; localTo: number }[] = [];

  for (let number = firstLine; number <= lastLine; number++) {
    const line = doc.line(number);
    const contentStart = inlineContentStart(line.text);
    const content = line.text.slice(contentStart);
    if (!content.trim()) continue;
    // 表格行统一走表格部件的编辑入口；普通行内命令不改表格源码。
    if (content.startsWith('|')) continue;
    const from = Math.max(selection.from, line.from + contentStart);
    const to = Math.min(selection.to, line.to);
    if (to <= from) continue;
    const result = toggleInlineMark(content, from - line.from - contentStart, to - line.from - contentStart, type);
    if (!result) continue;
    operations.push({
      from: line.from + contentStart,
      to: line.to,
      insert: result.source,
      localFrom: result.from,
      localTo: result.to,
    });
  }

  if (!operations.length) return null;
  operations.sort((a, b) => a.from - b.from);
  let delta = 0;
  const placed = operations.map(operation => {
    const start = operation.from + delta;
    delta += operation.insert.length - (operation.to - operation.from);
    return { ...operation, start };
  });
  const first = placed[0];
  const last = placed[placed.length - 1];
  return {
    changes: placed.map(operation => ({ from: operation.from, to: operation.to, insert: operation.insert })),
    selection: {
      anchor: Math.min(first.start + first.localFrom, last.start + last.localTo),
      head: Math.max(first.start + first.localFrom, last.start + last.localTo),
    },
  };
}

/** 给表格单元格的文本用：重算一个单元格的 Markdown，并把竖线按表格语法转义。 */
export function toggleTableCellMark(source: string, from: number, to: number, type: InlineMarkType): { source: string; from: number; to: number } | null {
  const parsed = toggleInlineMark(source, from, to, type);
  if (!parsed) return null;
  // 在表格单元格里，正文里的 `|` 必须转义；toggleInlineMark 的校验不知道外层是表格，
  // 因此这里做一次受控的转义并把选区按转义后的长度重算。
  const mapping = new Array<number>(parsed.source.length + 1);
  let output = '';
  for (let index = 0; index <= parsed.source.length; index++) {
    mapping[index] = output.length;
    if (index === parsed.source.length) break;
    const char = parsed.source[index];
    output += char === '|' ? '\\|' : char;
  }
  return { source: output, from: mapping[parsed.from], to: mapping[parsed.to] };
}
