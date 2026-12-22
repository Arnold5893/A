import { useEffect, useRef } from 'react';
import { EditorSelection, EditorState, StateEffect, StateField, Annotation, Transaction, type Extension } from '@codemirror/state';
import { EditorView, Decoration, WidgetType, keymap, drawSelection, type DecorationSet } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab, isolateHistory, redo, undo } from '@codemirror/commands';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { syntaxTree } from '@codemirror/language';
import { HighlightSyntax } from './markdown-syntax';
import { planInlineFormat, toggleTableCellMark } from './inline-format-plan';
import { insertEmptyInlineMark, type InlineMarkType } from './inline-commands';
import { addQuotePrefix, clearBlockPrefix, linePrefixChange, parseLinePrefix, removeQuotePrefix, toggleHeadingPrefix, toggleListPrefix, type ListKind } from './line-prefix';
import { readImages } from './DocumentImage';
import { registerSearchView } from './document-search';
import { imageMarkdown, parseImageText } from '../../../../../../packages/editor/project.js';
import { findLiveInlineSpans, INLINE_FORMAT_KIND_NODE, INLINE_FORMAT_MASK_NODES, INLINE_FORMAT_NODE_KIND, INLINE_FORMAT_NODE_MARK, type ExistingInlineSpan, type InlineMask, type LiveInlineKind } from '../../../../../../packages/editor/inline-preview.js';
import { nextTaskLinePrefix, parseTaskLine, planTaskLineInfo, planTaskSourceLine, replacePlanTaskTitle } from '../../../../../../packages/editor/task-line.js';
import { calloutDefaultTitle, calloutDefinition, calloutIconSvg, formatCalloutHeader, normalizeCalloutAttrs, parseCalloutHeader, type CalloutAttrs, type CalloutHeader } from '../../../../../../packages/editor/callout.js';
import { IMAGE_MAX_WIDTH, IMAGE_MIN_WIDTH } from '../../../../../../packages/contracts/images.js';
import '../../editor-text.css';

export interface TaskSnapshot {
  title: string;
  completed: boolean;
  version: number;
  habitId?: string | null;
  actualSeconds?: number;
}

export interface TextEditorCallbacks {
  resolveTask?: (taskId: string) => TaskSnapshot | undefined;
  onToggleTask?: (taskId: string, completed: boolean) => void;
  onOpenTask?: (taskId: string) => void;
  openLink?: (url: string) => void;
  onError?: (message: string) => void;
  resolveDocumentTitle?: (documentId: string) => string | undefined;
  resolveHabitTitle?: (habitId: string) => string | undefined;
  /** 计划框里删除/替换事项时，通知外壳把旧事项加入 deletedTaskIds。 */
  markTaskDeleted?: (taskId: string) => void;
  setDefaultGroup?: (groupId: string) => Promise<void> | void;
  referenceTask?: (groupId: string, taskId: string) => Promise<void> | void;
  unavailableTaskIds?: string[];
  /** 由外壳把计划框表格挂到 React（共享 App/Query 上下文）。 */
  mountPlanGroup?: (container: HTMLElement, props: import('./PlanGroupWidget').PlanGroupWidgetProps) => () => void;
}

export interface TextContextInfo {
  taskId: string | null;
  inPlan: boolean;
  groupId: string | null;
  isHabit: boolean;
  planPresentation: 'todo' | 'table';
  planTaskCount: number;
  lineText: string;
  hasSelection: boolean;
  surface: 'document' | 'table-cell';
  inCodeBlock: boolean;
  inCalloutHeader: boolean;
  insertBlocked: boolean;
}

export type TableAction = 'row-above' | 'row-below' | 'row-delete' | 'col-left' | 'col-right' | 'col-delete' | 'align-left' | 'align-center' | 'align-right' | 'delete-table';

export interface TextEditorApi {
  focus: (where?: 'start' | 'end') => void;
  getText: () => string;
  setText: (text: string) => void;
  insertSnippet: (snippet: string, caretOffset?: number) => void;
  insertImages: (files: File[], position?: number) => Promise<void>;
  wrapSelection: (before: string, after: string) => void;
  toggleLinePrefix: (prefix: string) => void;
  clearLineFormat: () => void;
  toggleCodeBlock: () => void;
  toggleQuote: () => void;
  undo: () => void;
  redo: () => void;
  selectAll: () => void;
  getContext: () => TextContextInfo;
  anchorTasks: (tasks: { taskId: string; title: string }[]) => void;
  getPlanTaskTitles: () => { taskId: string; title: string }[];
  reconcilePlanTaskTitles: (titles: Map<string, string>) => void;
  hasPendingPlanDraft: () => boolean;
  isComposing: () => boolean;
  setCursorAtPoint: (x: number, y: number, target?: Node | null) => void;
  deleteCurrentLine: () => void;
  tableAction: (from: number, action: TableAction, row: number, col: number) => void;
  newTaskAfter: (taskId: string) => void;
  togglePlanPresentation: (groupId: string) => void;
  convertPlanToChecklist: (groupId: string) => void;
  deletePlanGroup: (groupId: string) => void;
  addPlanTask: (groupId: string) => void;
  convertSelectionToPlan: () => void;
  replaceTaskIdentity: (taskId: string) => string | null;
}

interface Runtime {
  getCallbacks: () => TextEditorCallbacks;
  view: EditorView | null;
  extensions: Extension[];
  silent: boolean;
  activeTable: TableWidget | null;
  activeCell: HTMLElement | null;
}

const refreshEffect = StateEffect.define<null>();

const MARK_NODES: Record<string, string> = {
  StrongEmphasis: 'cm-md-strong',
  Emphasis: 'cm-md-em',
  Strikethrough: 'cm-md-strike',
  Highlight: 'cm-md-highlight',
  InlineCode: 'cm-md-code-inline'
};
const LIVE_INLINE_CLASSES: Record<LiveInlineKind, string> = {
  bold: 'cm-md-strong',
  italic: 'cm-md-em',
  strike: 'cm-md-strike',
  highlight: 'cm-md-highlight'
};
const INLINE_MARK_CLASS = 'cm-md-mark cm-md-inline-mark';
const HIDDEN_MARKS = new Set(['HeaderMark', 'EmphasisMark', 'StrikethroughMark', 'HighlightMark', 'CodeMark', 'LinkMark', 'URL', 'CodeInfo', 'QuoteMark']);
/** 行内标记在光标触及整个格式区间（包含两侧标记）时露出，以便逐个编辑标记字符。 */
const INLINE_MARK_PARENTS = new Set(['StrongEmphasis', 'Emphasis', 'Strikethrough', 'Highlight', 'InlineCode', 'Link']);
const HEADING_CLASSES: Record<string, string> = { ATXHeading1: 'cm-md-h1', ATXHeading2: 'cm-md-h2', ATXHeading3: 'cm-md-h3', ATXHeading4: 'cm-md-h4', ATXHeading5: 'cm-md-h5', ATXHeading6: 'cm-md-h6' };
const ATOM_FENCES = new Set(['calendarView', 'recordView', 'documentCollection', 'childDocument', 'habitDefinitionReference']);
const NAMED_FENCES: Record<string, string> = {
  plan: 'plan', columns: 'columns', column: 'column',
  calendar: 'calendarView', calendarView: 'calendarView',
  records: 'recordView', recordView: 'recordView',
  collection: 'documentCollection', documentCollection: 'documentCollection',
  doc: 'childDocument', childDocument: 'childDocument',
  habit: 'habitDefinitionReference', habitDefinitionReference: 'habitDefinitionReference'
};
const EMBED_LABELS: Record<string, { icon: string; label: string }> = {
  calendarView: { icon: '📅', label: '日历' },
  recordView: { icon: '▤', label: '总记录' },
  documentCollection: { icon: '🗂', label: '文档集合' },
  childDocument: { icon: '📄', label: '子文档' },
  habitDefinitionReference: { icon: '🔁', label: '习惯' }
};

const hiddenMark = Decoration.replace({});

function selectionLines(state: EditorState): Set<number> {
  const lines = new Set<number>();
  for (const range of state.selection.ranges) {
    const first = state.doc.lineAt(range.from).number;
    const last = state.doc.lineAt(range.to).number;
    for (let line = first; line <= last; line++) lines.add(line);
  }
  return lines;
}

function parseAttrs(source: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  for (const [key, value] of Object.entries(parseAttrValues(source))) attrs[key] = typeof value === 'string' ? value : JSON.stringify(value);
  return attrs;
}

/** 与 packages/editor/project.ts 的 readAttributes 保持一致，避免表格字段/尺寸/顺序被读成字符串。 */
function parseAttrValues(source: string): Record<string, unknown> {
  const attrs: Record<string, unknown> = {};
  for (const match of source.matchAll(/([A-Za-z_][\w-]*)=("(?:[^"\\]|\\.)*"|\[[^\]]*\]|\{[^}]*\}|[^\s]*)/g)) {
    const raw = match[2];
    if (/^["[{]/.test(raw)) { try { attrs[match[1]] = JSON.parse(raw); continue; } catch { /* 按字符串处理 */ } }
    if (/^(true|false|null|-?\d+(\.\d+)?)$/.test(raw)) { try { attrs[match[1]] = JSON.parse(raw); continue; } catch { /* 按字符串处理 */ } }
    attrs[match[1]] = raw;
  }
  return attrs;
}

function serializeAttrValues(attrs: Record<string, unknown>): string {
  const parts: string[] = [];
  for (const [key, value] of Object.entries(attrs)) {
    if (value === null || value === undefined) continue;
    const simple = typeof value === 'string' && /^[^\s",{}[\]]+$/.test(value);
    parts.push(key + '=' + (simple ? value : JSON.stringify(value)));
  }
  return parts.length ? ' ' + parts.join(' ') : '';
}

interface PlanBlock {
  groupId: string;
  presentation: string;
  attrs: Record<string, unknown>;
  openLine: number;
  closeLine: number;
  openFrom: number;
  openTo: number;
  closeFrom: number;
  closeTo: number;
  inner: { number: number; from: number; to: number; text: string }[];
}

interface FenceFrame { name: string; kind: string; openLine: number; attrs: string; }

/** 扫描 `:::` 围栏，返回光标所在的计划框（或按 groupId 查找）。[from,to] 是可编辑的整段范围。 */
function scanPlanBlocks(doc: EditorView['state']['doc'], from = 0, to = doc.length): PlanBlock[] {
  const blocks: PlanBlock[] = [];
  const stack: FenceFrame[] = [];
  let code: string | null = null;
  for (let n = 1; n <= doc.lines; n++) {
    const line = doc.line(n);
    if (line.to < from) continue;
    if (line.from > to) break;
    if (code) {
      if (new RegExp('^\\s*' + (code[0] === '`' ? '`' : '~') + '{' + code.length + ',}\\s*$').test(line.text)) code = null;
      continue;
    }
    if (!stack.length) {
      const open = /^\s*(`{3,}|~{3,})\s*\S*\s*$/.exec(line.text);
      if (open) { code = open[1]; continue; }
    }
    const fenceOpen = /^:::\s*(\S+)(.*)$/.exec(line.text);
    if (fenceOpen) {
      const name = fenceOpen[1];
      stack.push({ name, kind: NAMED_FENCES[name] ?? name, openLine: n, attrs: fenceOpen[2] ?? '' });
      continue;
    }
    if (/^:::\s*$/.test(line.text) && stack.length) {
      const frame = stack.pop()!;
      if (frame.kind === 'plan') {
        const open = doc.line(frame.openLine);
        const attrs = parseAttrValues(frame.attrs);
        const inner: PlanBlock['inner'] = [];
        for (let i = frame.openLine + 1; i < n; i++) { const l = doc.line(i); inner.push({ number: i, from: l.from, to: l.to, text: l.text }); }
        blocks.push({
          groupId: String(attrs.groupId ?? ''),
          presentation: String(attrs.presentation ?? 'todo'),
          attrs,
          openLine: frame.openLine,
          closeLine: n,
          openFrom: open.from,
          openTo: open.to,
          closeFrom: line.from,
          closeTo: line.to,
          inner
        });
      }
    }
  }
  return blocks;
}

function planBlockAt(doc: EditorView['state']['doc'], pos: number): PlanBlock | null {
  const blocks = scanPlanBlocks(doc);
  return blocks.find(block => pos >= block.openFrom && pos <= block.closeTo) ?? null;
}

function planBlockById(doc: EditorView['state']['doc'], groupId: string): PlanBlock | null {
  return scanPlanBlocks(doc).find(block => block.groupId === groupId) ?? null;
}

function selectionTouchesPlan(doc: EditorView['state']['doc'], from: number, to: number): boolean {
  return scanPlanBlocks(doc).some(block => from <= block.closeTo && to >= block.openFrom);
}

function codeBlockRanges(doc: EditorView['state']['doc']): { from: number; to: number }[] {
  const ranges: { from: number; to: number }[] = [];
  let open: { char: string; length: number; from: number } | null = null;
  for (let n = 1; n <= doc.lines; n++) {
    const line = doc.line(n);
    if (!open) {
      const match = /^\s*(`{3,}|~{3,})/.exec(line.text);
      if (match) open = { char: match[1][0], length: match[1].length, from: line.from };
      continue;
    }
    if (new RegExp('^\\s*' + (open.char === '`' ? '`' : '~') + '{' + open.length + ',}\\s*$').test(line.text)) {
      ranges.push({ from: open.from, to: line.to });
      open = null;
    }
  }
  if (open) ranges.push({ from: open.from, to: doc.length });
  return ranges;
}

function selectionTouchesCodeBlock(doc: EditorView['state']['doc'], from: number, to: number): boolean {
  return codeBlockRanges(doc).some(range => from <= range.to && to >= range.from);
}

function inCodeBlockAt(doc: EditorView['state']['doc'], pos: number): boolean {
  return codeBlockRanges(doc).some(range => pos >= range.from && pos <= range.to);
}

function parseCalloutLine(text: string): { prefix: string; inner: string; header: CalloutHeader } | null {
  const match = /^([ \t]*>)[ \t]?(.*)$/.exec(text);
  if (!match) return null;
  const header = parseCalloutHeader(match[2]);
  if (!header) return null;
  return { prefix: text.slice(0, match[0].length - match[2].length), inner: match[2], header };
}

function inCalloutHeaderAt(doc: EditorView['state']['doc'], pos: number): boolean {
  return !!parseCalloutLine(doc.lineAt(pos).text);
}

function selectionTouchesCalloutHeader(doc: EditorView['state']['doc'], from: number, to: number): boolean {
  const first = doc.lineAt(from).number;
  const last = doc.lineAt(to).number;
  for (let n = first; n <= last; n++) if (parseCalloutLine(doc.line(n).text)) return true;
  return false;
}

function selectionTouchesStructuredBlock(doc: EditorView['state']['doc'], from: number, to: number): boolean {
  return selectionTouchesPlan(doc, from, to) || selectionTouchesCodeBlock(doc, from, to) || selectionTouchesCalloutHeader(doc, from, to);
}

function rewritePlanAttrs(view: EditorView, groupId: string, patch: Record<string, unknown>): PlanBlock | null {
  const block = planBlockById(view.state.doc, groupId);
  if (!block) return null;
  const line = view.state.doc.line(block.openLine);
  const attrs = { ...block.attrs };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) delete attrs[key];
    else attrs[key] = value;
  }
  const text = '::: plan' + serializeAttrValues(attrs);
  view.dispatch({ changes: { from: line.from, to: line.to, insert: text } });
  return planBlockById(view.state.doc, groupId);
}

function parkCursorAfterPlan(view: EditorView, groupId: string) {
  const block = planBlockById(view.state.doc, groupId);
  if (!block) return;
  const pos = block.closeTo;
  if (pos >= view.state.doc.length) view.dispatch({ changes: { from: pos, insert: '\n' }, selection: EditorSelection.cursor(pos + 1) });
  else view.dispatch({ selection: EditorSelection.cursor(Math.min(pos + 1, view.state.doc.length)) });
}

function addPlanTaskLine(view: EditorView, groupId: string, afterTaskId?: string, options?: { focus?: boolean; title?: string }) {
  const block = planBlockById(view.state.doc, groupId);
  if (!block) return;
  const after = afterTaskId ? block.inner.find(line => parseTaskLine(line.text)?.anchor?.taskId === afterTaskId) : undefined;
  const keepFocus = options?.focus === false;
  const title = (options?.title ?? '').replace(/[\r\n]+/g, ' ').trim();
  const line = '- [ ] ' + title;
  if (after) {
    const insert = '\n' + line;
    view.dispatch(keepFocus ? { changes: { from: after.to, insert } } : { changes: { from: after.to, insert }, selection: EditorSelection.cursor(after.to + insert.length) });
  } else {
    const at = block.closeFrom;
    const insert = line + '\n';
    view.dispatch(keepFocus ? { changes: { from: at, insert } } : { changes: { from: at, insert }, selection: EditorSelection.cursor(at + insert.length - 1) });
  }
  if (!keepFocus) view.focus();
}

function removePlanTaskLine(view: EditorView, taskId: string, options?: { focus?: boolean }) {
  const target = scanPlanBlocks(view.state.doc).flatMap(item => item.inner).find(line => parseTaskLine(line.text)?.anchor?.taskId === taskId);
  if (!target) return;
  const doc = view.state.doc;
  const from = target.to < doc.length ? target.from : Math.max(0, target.from - 1);
  const to = target.to < doc.length ? target.to + 1 : target.to;
  view.dispatch({ changes: { from, to, insert: '' } });
  if (options?.focus !== false) view.focus();
}

/** 删除整行并保持相邻行换行不丢失；删除后优先把光标落回上一条计划事项。 */
function deleteDocumentLine(view: EditorView, lineNumber: number, planOpenLine?: number) {
  const doc = view.state.doc;
  if (lineNumber < 1 || lineNumber > doc.lines) return;
  const line = doc.line(lineNumber);
  const from = line.to < doc.length ? line.from : Math.max(0, line.from - 1);
  const to = line.to < doc.length ? line.to + 1 : line.to;
  let anchor = from;
  if (planOpenLine !== undefined) {
    if (lineNumber - 1 > planOpenLine) anchor = Math.max(0, line.from - 1);
    else {
      const plan = planBlockAt(doc, line.from);
      const close = plan ? doc.line(plan.closeLine) : null;
      if (close) anchor = close.to < doc.length ? close.to + 1 - (to - from) : doc.length - (to - from);
    }
  }
  const nextLength = doc.length - (to - from);
  view.dispatch({ changes: { from, to, insert: '' }, selection: EditorSelection.cursor(Math.max(0, Math.min(anchor, nextLength))) });
  view.focus();
}

/** 光标停在隐藏的复选框/锚点前缀内时，Delete 作用于标题首字，而不是结构性前缀。 */
function deleteTaskTitleAtPrefix(view: EditorView): boolean {
  const selection = view.state.selection.main;
  if (!selection.empty) return false;
  const line = view.state.doc.lineAt(selection.head);
  const parsed = parseTaskLine(line.text);
  if (!parsed?.hasCheckbox || !parsed.hasAnchor || !parsed.title) return false;
  const titleStart = line.from + parsed.titleFrom;
  if (selection.head >= titleStart) return false;
  const first = Array.from(parsed.title)[0] ?? '';
  const length = Math.max(1, first.length);
  view.dispatch({
    changes: { from: titleStart, to: titleStart + length, insert: '' },
    selection: EditorSelection.cursor(titleStart)
  });
  return true;
}

function deleteEmptyPlanTask(view: EditorView, runtime: Runtime): boolean {
  const selection = view.state.selection.main;
  if (!selection.empty) return false;
  const doc = view.state.doc;
  const line = doc.lineAt(selection.head);
  const plan = planBlockAt(doc, line.from);
  if (!plan || line.number <= plan.openLine || line.number >= plan.closeLine) return false;
  const parsed = parseTaskLine(line.text);
  if (!parsed?.hasCheckbox || parsed.title.trim()) return false;
  if (parsed.anchor) runtime.getCallbacks().markTaskDeleted?.(parsed.anchor.taskId);
  deleteDocumentLine(view, line.number, plan.openLine);
  return true;
}

function replacePlanBlockRange(view: EditorView, block: PlanBlock, insert: string) {
  const doc = view.state.doc;
  const from = block.openFrom;
  let to = block.closeTo;
  if (!insert && to < doc.length && doc.sliceString(to, to + 1) === '\n') to += 1;
  else if (!insert && from > 0 && doc.sliceString(from - 1, from) === '\n') {
    view.dispatch({ changes: { from: from - 1, to, insert: '' }, selection: EditorSelection.cursor(Math.max(0, from - 1)) });
    view.focus();
    return;
  }
  view.dispatch({ changes: { from, to, insert }, selection: EditorSelection.cursor(Math.min(from + insert.length, doc.length + insert.length - (to - from))) });
  view.focus();
}

function escapePlanTitle(title: string) {
  return title.replace(/([\\`*_[\]~=])/g, '\\$1');
}

function convertPlanToChecklistIn(view: EditorView, groupId: string, runtime: Runtime) {
  const block = planBlockById(view.state.doc, groupId);
  if (!block) return;
  const callbacks = runtime.getCallbacks();
  const lines: string[] = [];
  for (const line of block.inner) {
    if (!line.text.trim()) continue;
    const parsed = parseTaskLine(line.text);
    const snapshot = parsed?.anchor ? callbacks.resolveTask?.(parsed.anchor.taskId) : undefined;
    const title = parsed?.title ?? line.text.trim();
    const checked = snapshot?.completed ?? parsed?.checkbox?.checked ?? false;
    lines.push('- [' + (checked ? 'x' : ' ') + '] ' + escapePlanTitle(title));
  }
  replacePlanBlockRange(view, block, lines.join('\n'));
}

function deletePlanBlockIn(view: EditorView, groupId: string) {
  const block = planBlockById(view.state.doc, groupId);
  if (!block) return;
  replacePlanBlockRange(view, block, '');
}

function convertSelectionToPlanIn(view: EditorView) {
  const { from, to } = view.state.selection.main;
  if (selectionTouchesStructuredBlock(view.state.doc, from, to) || planBlockAt(view.state.doc, from) || planBlockAt(view.state.doc, Math.max(from, to - 1))) return;
  const text = view.state.doc.sliceString(from, to);
  const titles = text.split('\n').map(line => line.trim()).filter(Boolean);
  if (!titles.length) return;
  const groupId = crypto.randomUUID();
  const snippet = `::: plan groupId=${groupId} presentation=todo\n` + titles.map(title => `- [ ] ${title}`).join('\n') + '\n:::';
  view.dispatch({ changes: { from, to, insert: snippet }, selection: EditorSelection.cursor(from + snippet.length) });
  view.focus();
}

function replaceTaskIdentityIn(view: EditorView, taskId: string): string | null {
  const target = scanPlanBlocks(view.state.doc).flatMap(block => block.inner).find(line => parseTaskLine(line.text)?.anchor?.taskId === taskId);
  if (!target) return null;
  const parsed = parseTaskLine(target.text);
  if (!parsed?.anchor) return null;
  const id = crypto.randomUUID();
  const at = target.from + parsed.anchor.from + 3;
  view.dispatch({ changes: { from: at, to: target.from + parsed.anchor.to, insert: id } });
  return id;
}

function newTaskAfterIn(view: EditorView, taskId: string) {
  const targetBlock = scanPlanBlocks(view.state.doc).find(block => block.inner.some(line => parseTaskLine(line.text)?.anchor?.taskId === taskId));
  if (targetBlock) addPlanTaskLine(view, targetBlock.groupId, taskId);
}

function overlaps(ranges: [number, number][], from: number, to: number): boolean {
  for (const [start, end] of ranges) if (from < end && to > start) return true;
  return false;
}

function insideRanges(ranges: [number, number][], from: number, to: number): boolean {
  for (const [start, end] of ranges) if (from >= start && to <= end) return true;
  return false;
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** 表格/嵌入里的行内渲染：够用即可，覆盖 Obsidian 常用行内语法。 */
function renderInline(text: string): string {
  let out = '';
  let index = 0;
  const word = /[\p{L}\p{N}]/u;
  while (index < text.length) {
    const char = text[index];
    if (text.startsWith('<br>', index) || text.startsWith('<br/>', index)) { out += '<br>'; index += text[index + 3] === '/' ? 5 : 4; continue; }
    if (char === '\\' && index + 1 < text.length) { out += escapeHtml(text[index + 1]); index += 2; continue; }
    const pair = text.startsWith('**', index) ? '**' : text.startsWith('__', index) && !word.test(text[index - 1] ?? '') ? '__' : text.startsWith('~~', index) ? '~~' : text.startsWith('==', index) ? '==' : null;
    if (pair) {
      const close = text.indexOf(pair, index + 2);
      if (close > index + 1) {
        const inner = renderInline(text.slice(index + pair.length, close));
        const tag = pair === '~~' ? 's' : pair === '==' ? 'mark' : 'strong';
        out += `<${tag}>${inner}</${tag}>`;
        index = close + pair.length; continue;
      }
    }
    if ((char === '*' || char === '_') && (char === '*' || !word.test(text[index - 1] ?? '')) && text[index + 1] && !/\s/.test(text[index + 1])) {
      const close = text.indexOf(char, index + 1);
      if (close > index + 1 && !/\s/.test(text[close - 1])) {
        out += `<em>${renderInline(text.slice(index + 1, close))}</em>`;
        index = close + 1; continue;
      }
    }
    if (char === '`') {
      const close = text.indexOf('`', index + 1);
      if (close > index) { out += `<code>${escapeHtml(text.slice(index + 1, close))}</code>`; index = close + 1; continue; }
    }
    if (char === '[') {
      const close = text.indexOf(']', index + 1);
      if (close > index && text[close + 1] === '(') {
        const end = text.indexOf(')', close + 2);
        if (end > close) { out += `<a class="cm-md-link" data-href="${escapeHtml(text.slice(close + 2, end))}">${renderInline(text.slice(index + 1, close))}</a>`; index = end + 1; continue; }
      }
    }
    out += escapeHtml(char);
    index++;
  }
  return out;
}

interface Touch {
  from: number;
  to: number;
  decoration: Decoration;
  widget?: WidgetType;
}

class CheckboxWidget extends WidgetType {
  constructor(
    readonly checked: boolean,
    readonly taskId: string | null,
    readonly disabled: boolean,
    readonly markerFrom: number,
    readonly runtime: Runtime,
    readonly titleFrom: number,
    readonly lineFrom: number,
    readonly lineTo: number
  ) { super(); }
  eq(other: CheckboxWidget) {
    return other.checked === this.checked && other.taskId === this.taskId && other.disabled === this.disabled &&
      other.markerFrom === this.markerFrom && other.titleFrom === this.titleFrom &&
      other.lineFrom === this.lineFrom && other.lineTo === this.lineTo;
  }
  toDOM(view: EditorView) {
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.className = 'cm-md-checkbox';
    box.addEventListener('mousedown', event => event.preventDefault());
    const wrap = document.createElement('span');
    wrap.className = 'cm-md-checkbox-wrap';
    wrap.contentEditable = 'false';
    wrap.append(box);
    this.bind(box, view);
    return wrap;
  }
  updateDOM(dom: HTMLElement, view: EditorView, previous: this) {
    // 保存补入身份、行位置变化时保留原生控件；切换选中值时避免浏览器回滚被取消的 click。
    const box = dom.firstElementChild;
    if (!(box instanceof HTMLInputElement) || previous.checked !== this.checked) return false;
    this.bind(box, view);
    return true;
  }
  private bind(box: HTMLInputElement, view: EditorView) {
    box.checked = this.checked;
    box.disabled = this.disabled;
    box.setAttribute('aria-label', this.taskId ? '完成事项' : '完成待办');
    box.onclick = event => {
      event.preventDefault();
      event.stopPropagation();
      if (this.disabled) return;
      const selectionInLine = view.state.selection.ranges.some(range => range.from >= this.lineFrom && range.to <= this.lineTo);
      if (this.taskId) {
        this.runtime.getCallbacks().onToggleTask?.(this.taskId, !this.checked);
      } else {
        // 正文里的普通待办改源码里的勾选字符
        view.dispatch({ changes: { from: this.markerFrom + 1, to: this.markerFrom + 2, insert: this.checked ? ' ' : 'x' } });
      }
      // 从其它行点击复选框时把光标带进本行标题，避免随后 Delete 以旧光标合并行。
      if (!selectionInLine) {
        view.dispatch({ selection: EditorSelection.cursor(this.titleFrom) });
        view.focus();
      }
    };
    const id = this.taskId;
    box.onkeydown = id ? event => {
      if (event.isComposing || (event.key !== 'Backspace' && event.key !== 'Delete')) return;
      event.preventDefault();
      event.stopPropagation();
      this.runtime.getCallbacks().markTaskDeleted?.(id);
      removePlanTaskLine(view, id);
    } : null;
  }
  ignoreEvent() { return true; }
}

class BulletWidget extends WidgetType {
  eq() { return true; }
  toDOM() {
    const span = document.createElement('span');
    span.className = 'cm-md-bullet';
    span.textContent = '•';
    return span;
  }
  ignoreEvent() { return true; }
}

class HrWidget extends WidgetType {
  eq() { return true; }
  toDOM() {
    const span = document.createElement('span');
    span.className = 'cm-md-hr';
    return span;
  }
  ignoreEvent() { return true; }
}

function calloutVisual(attrs: CalloutAttrs | null | undefined) {
  const normalized = normalizeCalloutAttrs(attrs);
  const definition = calloutDefinition(normalized.type);
  return { attrs: normalized, definition };
}

function toggleCalloutFold(view: EditorView, from: number) {
  const doc = view.state.doc;
  if (from < 0 || from > doc.length) return;
  const line = doc.lineAt(from);
  const callout = parseCalloutLine(line.text);
  if (!callout?.header.fold) return;
  const nextFold = callout.header.fold === '-' ? '+' : '-';
  view.dispatch({
    changes: {
      from: line.from + callout.prefix.length,
      to: line.to,
      insert: formatCalloutHeader({ ...callout.header, fold: nextFold })
    }
  });
  view.focus();
}

function calloutFoldButton(view: EditorView, from: number, fold: '+' | '-') {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'callout-fold';
  button.setAttribute('aria-label', fold === '-' ? '展开标注' : '折叠标注');
  button.textContent = fold === '-' ? '▸' : '▾';
  button.addEventListener('mousedown', event => { event.preventDefault(); event.stopPropagation(); });
  button.addEventListener('click', event => {
    event.preventDefault();
    event.stopPropagation();
    toggleCalloutFold(view, from);
  });
  return button;
}

class CalloutHeaderWidget extends WidgetType {
  constructor(readonly attrs: CalloutAttrs, readonly headerFrom: number) { super(); }
  eq(other: CalloutHeaderWidget) {
    return other.headerFrom === this.headerFrom && JSON.stringify(normalizeCalloutAttrs(other.attrs)) === JSON.stringify(normalizeCalloutAttrs(this.attrs));
  }
  toDOM(view: EditorView) {
    const { attrs, definition } = calloutVisual(this.attrs);
    const container = document.createElement('span');
    container.className = 'cm-md-callout-header-inner';
    container.contentEditable = 'false';
    container.dataset.callout = attrs.type;
    container.style.setProperty('--callout-color', definition.color);
    const icon = document.createElement('span');
    icon.className = 'callout-icon';
    icon.innerHTML = calloutIconSvg(attrs.type);
    const title = document.createElement('span');
    title.className = 'callout-title-inner';
    title.innerHTML = attrs.title ? renderInline(attrs.title) : escapeHtml(calloutDefaultTitle(attrs.type));
    container.append(icon, title);
    if (attrs.fold) container.append(calloutFoldButton(view, this.headerFrom, attrs.fold));
    container.addEventListener('mousedown', event => {
      event.preventDefault();
      event.stopPropagation();
      view.dispatch({ selection: EditorSelection.cursor(this.headerFrom), scrollIntoView: true });
      view.focus();
    });
    return container;
  }
  ignoreEvent() { return true; }
}

class CalloutWidget extends WidgetType {
  constructor(readonly attrs: CalloutAttrs, readonly body: string[], readonly bodyCursors: number[], readonly from: number, readonly headEnd: number) { super(); }
  eq(other: CalloutWidget) {
    return JSON.stringify(normalizeCalloutAttrs(other.attrs)) === JSON.stringify(normalizeCalloutAttrs(this.attrs)) &&
      other.from === this.from && other.headEnd === this.headEnd &&
      other.bodyCursors.length === this.bodyCursors.length && other.bodyCursors.every((pos, index) => pos === this.bodyCursors[index]) &&
      other.body.length === this.body.length && other.body.every((line, index) => line === this.body[index]);
  }
  toDOM(view: EditorView) {
    const { attrs, definition } = calloutVisual(this.attrs);
    const aside = document.createElement('div');
    aside.className = 'document-callout callout cm-md-callout-widget';
    aside.dataset.type = 'callout';
    aside.dataset.callout = attrs.type;
    aside.style.setProperty('--callout-color', definition.color);
    aside.contentEditable = 'false';
    const header = document.createElement('div');
    header.className = 'callout-title';
    const icon = document.createElement('span');
    icon.className = 'callout-icon';
    icon.innerHTML = calloutIconSvg(attrs.type);
    const title = document.createElement('span');
    title.className = 'callout-title-inner';
    title.innerHTML = attrs.title ? renderInline(attrs.title) : escapeHtml(calloutDefaultTitle(attrs.type));
    header.append(icon, title);
    if (attrs.fold) header.append(calloutFoldButton(view, this.from, attrs.fold));
    header.addEventListener('mousedown', event => {
      event.preventDefault();
      event.stopPropagation();
      view.dispatch({ selection: EditorSelection.cursor(this.from), scrollIntoView: true });
      view.focus();
    });
    const body = document.createElement('div');
    body.className = 'callout-content';
    const enter = (lineIndex = 0) => {
      const cursor = this.bodyCursors[Math.min(Math.max(lineIndex, 0), Math.max(0, this.bodyCursors.length - 1))];
      if (cursor !== undefined) {
        view.dispatch({ selection: EditorSelection.cursor(cursor), scrollIntoView: true });
      } else {
        const insert = '\n> ';
        view.dispatch({ changes: { from: this.headEnd, insert }, selection: EditorSelection.cursor(this.headEnd + insert.length), scrollIntoView: true });
      }
      view.focus();
    };
    if (this.body.length) {
      this.body.forEach((line, index) => {
        const p = document.createElement('p');
        if (line) p.innerHTML = renderInline(line);
        else p.append(document.createElement('br'));
        p.addEventListener('mousedown', event => {
          event.preventDefault();
          event.stopPropagation();
          enter(index);
        });
        body.append(p);
      });
    } else {
      const p = document.createElement('p');
      p.addEventListener('mousedown', event => { event.preventDefault(); event.stopPropagation(); enter(0); });
      body.append(p);
    }
    body.addEventListener('mousedown', event => {
      if (event.defaultPrevented) return;
      event.preventDefault();
      event.stopPropagation();
      enter();
    });
    aside.append(header);
    if (attrs.fold !== '-') aside.append(body);
    return aside;
  }
  ignoreEvent() { return true; }
}

const planGroupCleanup = new WeakMap<HTMLElement, () => void>();

class PlanTableWidget extends WidgetType {
  constructor(
    readonly from: number,
    readonly to: number,
    readonly groupId: string,
    readonly attrs: Record<string, unknown>,
    readonly taskIds: string[],
    readonly unavailableIds: string[],
    readonly runtime: Runtime
  ) { super(); }
  eq(other: PlanTableWidget) {
    return other.from === this.from && other.to === this.to && other.groupId === this.groupId
      && JSON.stringify(other.attrs) === JSON.stringify(this.attrs)
      && other.taskIds.join(',') === this.taskIds.join(',')
      && other.unavailableIds.join(',') === this.unavailableIds.join(',');
  }
  toDOM(view: EditorView) {
    const host = document.createElement('div');
    host.className = 'cm-md-plan-table-widget';
    const callbacks = this.runtime.getCallbacks();
    const { groupId, attrs, taskIds, unavailableIds } = this;
    const cleanup = callbacks.mountPlanGroup?.(host, {
      groupId,
      attrs,
      taskIds,
      unavailableIds,
      updateAttrs: patch => {
        rewritePlanAttrs(view, groupId, patch);
        if (patch.presentation === 'todo') { parkCursorAfterPlan(view, groupId); view.focus(); }
      },
      addTask: (afterTaskId, title) => addPlanTaskLine(view, groupId, afterTaskId, { focus: false, title }),
      removeTask: taskId => { callbacks.markTaskDeleted?.(taskId); removePlanTaskLine(view, taskId, { focus: false }); },
      convertToChecklist: () => convertPlanToChecklistIn(view, groupId, this.runtime),
      deleteGroup: () => deletePlanBlockIn(view, groupId),
      setDefaultGroup: () => callbacks.setDefaultGroup?.(groupId),
      referenceTask: taskId => callbacks.referenceTask?.(groupId, taskId)
    });
    if (!cleanup) {
      host.textContent = '计划框（表格视图需要应用上下文）';
      host.classList.add('cm-md-plan-table-fallback');
    } else planGroupCleanup.set(host, cleanup);
    return host;
  }
  destroy(dom: HTMLElement) {
    const cleanup = planGroupCleanup.get(dom);
    planGroupCleanup.delete(dom);
    cleanup?.();
  }
  ignoreEvent() { return true; }
}

type ImageFrameElement = HTMLElement & { imageSelectionCleanup?: () => void };

class ImageWidget extends WidgetType {
  constructor(readonly src: string, readonly alt: string, readonly title: string, readonly width: number | null, readonly from: number, readonly to: number, readonly raw: string) { super(); }
  eq(other: ImageWidget) { return other.src === this.src && other.alt === this.alt && other.title === this.title && other.width === this.width && other.from === this.from && other.to === this.to; }
  toDOM(view: EditorView) {
    const frame = document.createElement('div') as ImageFrameElement;
    frame.className = 'document-image-frame cm-md-image-frame';
    frame.contentEditable = 'false';
    frame.dataset.imageFrom = String(this.from);
    const image = document.createElement('img');
    image.className = 'cm-md-image document-image';
    image.src = this.src;
    image.alt = this.alt;
    if (this.title) image.title = this.title;
    image.draggable = false;
    const paint = (width: number | null) => {
      frame.style.width = width ? `${width}px` : 'fit-content';
      image.style.width = width ? '100%' : '';
      frame.classList.toggle('resizing', false);
    };
    paint(this.width);
    const handle = document.createElement('button');
    handle.type = 'button';
    handle.className = 'image-resize-handle';
    handle.setAttribute('aria-label', '等比例缩放图片');
    const currentWidth = () => Math.round(frame.getBoundingClientRect().width || image.getBoundingClientRect().width || (this.width ?? 0));
    const clamp = (width: number) => Math.max(IMAGE_MIN_WIDTH, Math.min(IMAGE_MAX_WIDTH, Math.round(frame.parentElement?.clientWidth || IMAGE_MAX_WIDTH), Math.round(width)));
    const commit = (width: number | null) => {
      const current = view.state.doc.sliceString(this.from, this.to);
      if (current !== this.raw && parseImageText(current) === null) return;
      const next = imageMarkdown({ src: this.src, alt: this.alt, ...(this.title ? { title: this.title } : {}), ...(width ? { width } : {}) });
      if (next === current) { paint(width); return; }
      const focusedHandle = document.activeElement === handle;
      view.dispatch({
        changes: { from: this.from, to: this.to, insert: next },
        annotations: [tableSync.of(true), isolateHistory.of('full')]
      });
      if (focusedHandle) requestAnimationFrame(() => view.dom.querySelector<HTMLButtonElement>(`.cm-md-image-frame[data-image-from="${this.from}"] .image-resize-handle`)?.focus());
    };
    let drag: { id: number; x: number; width: number; next: number } | null = null;
    const cancel = () => {
      const current = drag; drag = null;
      if (current && handle.hasPointerCapture(current.id)) handle.releasePointerCapture(current.id);
      frame.classList.remove('resizing');
      paint(this.width);
    };
    handle.addEventListener('pointerdown', event => {
      if (event.button !== 0) return;
      event.preventDefault(); event.stopPropagation();
      const width = image.getBoundingClientRect().width;
      drag = { id: event.pointerId, x: event.clientX, width, next: width };
      handle.setPointerCapture(event.pointerId);
      frame.classList.add('resizing');
    });
    handle.addEventListener('pointermove', event => {
      if (!drag || event.pointerId !== drag.id) return;
      drag.next = clamp(drag.width + event.clientX - drag.x);
      frame.style.width = `${drag.next}px`;
      image.style.width = '100%';
    });
    const focusFrame = () => requestAnimationFrame(() => {
      if (!view.dom.isConnected) return;
      const next = view.dom.querySelector<HTMLElement>(`.cm-md-image-frame[data-image-from="${this.from}"]`);
      if (!next) return;
      next.classList.add('selected');
      next.focus({ preventScroll: true });
    });
    handle.addEventListener('pointerup', event => {
      if (!drag || event.pointerId !== drag.id) return;
      const width = clamp(drag.next); cancel(); commit(width); focusFrame();
    });
    handle.addEventListener('pointercancel', cancel);
    handle.addEventListener('lostpointercapture', () => { if (drag) cancel(); });
    handle.addEventListener('dblclick', event => { event.preventDefault(); commit(null); focusFrame(); });
    handle.addEventListener('keydown', event => {
      if (event.key === 'Escape') { event.preventDefault(); cancel(); return; }
      const direction = ['ArrowRight', 'ArrowUp'].includes(event.key) ? 1 : ['ArrowLeft', 'ArrowDown'].includes(event.key) ? -1 : 0;
      if (!direction) return;
      event.preventDefault(); event.stopPropagation();
      commit(clamp(currentWidth() + direction * (event.shiftKey ? 50 : 10)));
    });
    const select = (next: boolean) => {
      frame.classList.toggle('selected', next);
      image.classList.toggle('ProseMirror-selectednode', next);
    };
    let removeImageSelection: () => void = () => {};
    const onImagePointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && frame.contains(event.target)) return;
      removeImageSelection();
    };
    const onImageKeyDown = (event: KeyboardEvent) => {
      // 焦点还在图片/缩放手柄时，让图片自己的键盘处理负责缩放、删除和退出。
      if (event.target instanceof Node && frame.contains(event.target)) return;
      if (event.isComposing || event.keyCode === 229) { removeImageSelection(); return; }
      if (event.key === 'Backspace' || event.key === 'Delete') {
        event.preventDefault(); event.stopPropagation();
        if (view.dom.contains(frame) && this.to <= view.state.doc.length) {
          const current = view.state.doc.sliceString(this.from, this.to);
          if (current === this.raw || parseImageText(current)) {
            view.dispatch({ changes: { from: this.from, to: this.to, insert: '' }, selection: EditorSelection.cursor(this.from), annotations: isolateHistory.of('full') });
          }
        }
        removeImageSelection();
        view.focus();
        return;
      }
      removeImageSelection();
    };
    removeImageSelection = () => {
      frame.classList.remove('selected');
      image.classList.remove('ProseMirror-selectednode');
      view.dom.removeEventListener('keydown', onImageKeyDown, true);
      document.removeEventListener('pointerdown', onImagePointerDown, true);
      if (frame.imageSelectionCleanup === removeImageSelection) delete frame.imageSelectionCleanup;
    };
    const parkAfterImage = () => {
      const doc = view.state.doc;
      const line = doc.lineAt(Math.min(this.to, doc.length));
      if (line.number < doc.lines) {
        view.dispatch({ selection: EditorSelection.cursor(doc.line(line.number + 1).from), scrollIntoView: true });
      } else {
        // 图片是块级部件；如果它正好在文档末尾，补一个空行作为图片后面的文字位置。
        view.dispatch({ changes: { from: doc.length, insert: '\n' }, selection: EditorSelection.cursor(doc.length + 1), scrollIntoView: true, annotations: isolateHistory.of('full') });
      }
    };
    const activateForEditing = () => {
      for (const other of view.dom.querySelectorAll<ImageFrameElement>('.cm-md-image-frame.selected')) {
        if (other === frame) continue;
        other.imageSelectionCleanup?.();
        other.classList.remove('selected');
        other.querySelector<HTMLElement>('img')?.classList.remove('ProseMirror-selectednode');
      }
      removeImageSelection();
      select(true);
      parkAfterImage();
      frame.imageSelectionCleanup = removeImageSelection;
      view.dom.addEventListener('keydown', onImageKeyDown, true);
      document.addEventListener('pointerdown', onImagePointerDown, true);
      view.focus();
    };
    frame.addEventListener('mousedown', event => event.stopPropagation());
    frame.addEventListener('click', event => {
      if (event.target instanceof Element && event.target.closest('.image-resize-handle')) return;
      event.preventDefault(); event.stopPropagation();
      activateForEditing();
    });
    frame.addEventListener('keydown', event => {
      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && !event.altKey && (key === 'z' || key === 'y')) {
        const command = key === 'z' && !event.shiftKey ? undo : redo;
        if (command(view)) { event.preventDefault(); event.stopPropagation(); view.focus(); }
        return;
      }
      if ((event.key === 'Backspace' || event.key === 'Delete') && frame.classList.contains('selected')) {
        event.preventDefault(); event.stopPropagation();
        const current = view.state.doc.sliceString(this.from, this.to);
        if (current === this.raw || parseImageText(current)) {
          view.dispatch({ changes: { from: this.from, to: this.to, insert: '' }, selection: EditorSelection.cursor(this.from), annotations: isolateHistory.of('full') });
          view.focus();
        }
      } else if (event.key === 'Enter') {
        event.preventDefault(); event.stopPropagation();
        activateForEditing();
      }
    });
    frame.tabIndex = 0;
    frame.append(image, handle);
    return frame;
  }
  ignoreEvent() { return true; }
  destroy(dom: HTMLElement) { (dom as ImageFrameElement).imageSelectionCleanup?.(); }
}

class CodeBlockWidget extends WidgetType {
  constructor(readonly code: string, readonly language: string, readonly from: number) { super(); }
  eq(other: CodeBlockWidget) { return other.code === this.code && other.language === this.language && other.from === this.from; }
  toDOM(view: EditorView) {
    const wrapper = document.createElement('div');
    wrapper.className = 'cm-md-code-widget';
    if (this.language) {
      const label = document.createElement('span');
      label.className = 'cm-md-code-lang';
      label.textContent = this.language;
      wrapper.append(label);
    }
    const pre = document.createElement('pre');
    const code = document.createElement('code');
    code.textContent = this.code;
    pre.append(code);
    wrapper.append(pre);
    wrapper.addEventListener('mousedown', event => {
      event.preventDefault();
      view.dispatch({ selection: { anchor: this.from }, scrollIntoView: true });
      view.focus();
    });
    return wrapper;
  }
  ignoreEvent() { return true; }
}

type TableAlign = 'left' | 'center' | 'right' | null;

interface TableFocusHint {
  row: number;
  col: number;
  autoRow?: boolean;
}

/** 编辑器自己同步表格源文本的事务（用于区分用户输入，避免误抢焦点）。 */
const tableSync = Annotation.define<boolean>();
/** 插入表格等主动操作后，允许把焦点送进第一个单元格。 */
const tableFocus = Annotation.define<boolean>();
/** 编辑器自己把光标挪到表格之后的事务，不应再被当成「光标进入了表格」。 */
const tablePark = Annotation.define<boolean>();

function tableAlignOf(cell: string): TableAlign {
  const text = cell.trim();
  if (!text) return null;
  if (/^:.*:$/.test(text)) return 'center';
  if (/^:/.test(text)) return 'left';
  if (/:$/.test(text)) return 'right';
  return null;
}

function splitTableRow(line: string): string[] {
  let text = line.trim();
  if (text.startsWith('|')) text = text.slice(1);
  if (text.endsWith('|') && !text.endsWith('\\|')) text = text.slice(0, -1);
  const cells: string[] = [];
  let current = '';
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (char === '\\' && text[index + 1] === '|') { current += '|'; index++; continue; }
    if (char === '|') { cells.push(current.trim()); current = ''; continue; }
    current += char;
  }
  cells.push(current.trim());
  return cells;
}

function isSeparatorRow(text: string): boolean {
  if (!text.includes('|')) return false;
  const cells = splitTableRow(text);
  return cells.length > 0 && cells.every(cell => /^:?-+:?$/.test(cell.trim()));
}

function parseTableLines(lines: string[]): { rows: string[][]; aligns: TableAlign[] } {
  const header = splitTableRow(lines[0] ?? '');
  const aligns = splitTableRow(lines[1] ?? '').map(tableAlignOf);
  const rows = [header, ...lines.slice(2).map(splitTableRow)];
  const width = Math.max(1, aligns.length, ...rows.map(row => row.length));
  const pad = (row: string[]) => Array.from({ length: width }, (_, index) => row[index] ?? '');
  return {
    rows: rows.map(pad),
    aligns: Array.from({ length: width }, (_, index) => aligns[index] ?? null)
  };
}

function escapeTablePipe(cell: string): string {
  let out = '';
  for (let index = 0; index < cell.length; index++) {
    const char = cell[index];
    if (char === '|' && cell[index - 1] !== '\\') out += '\\|';
    else out += char;
  }
  return out;
}

function serializeTable(rows: string[][], aligns: TableAlign[]): string {
  const width = Math.max(1, aligns.length, ...rows.map(row => row.length));
  const rowText = (row: string[]) => Array.from({ length: width }, (_, index) => escapeTablePipe(row[index] ?? '')).join(' | ');
  const separator = Array.from({ length: width }, (_, index) => aligns[index] === 'center' ? ':---:' : aligns[index] === 'left' ? ':---' : aligns[index] === 'right' ? '---:' : '---').join(' | ');
  const body = rows.slice(1).map(row => '| ' + rowText(row) + ' |');
  return ['| ' + rowText(rows[0] ?? []) + ' |', '| ' + separator + ' |', ...body].join('\n');
}

function tableColumnAt(lineText: string, offset: number): number {
  let pipes = 0;
  for (let index = 0; index < offset && index < lineText.length; index++) {
    if (lineText[index] === '\\') { index++; continue; }
    if (lineText[index] === '|') pipes++;
  }
  const leading = /^\s*\|/.test(lineText);
  return Math.max(0, leading ? pipes - 1 : pipes);
}

function cellSelectionOffsets(cell: HTMLElement): { from: number; to: number } | null {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  if (!cell.contains(range.startContainer) || !cell.contains(range.endContainer)) return null;
  const probe = document.createRange();
  probe.selectNodeContents(cell);
  try {
    probe.setEnd(range.startContainer, range.startOffset);
    const from = probe.toString().length;
    probe.setEnd(range.endContainer, range.endOffset);
    const to = probe.toString().length;
    return { from: Math.min(from, to), to: Math.max(from, to) };
  } catch {
    return null;
  }
}

function restoreTableCellFocus(view: EditorView, from: number, row: number, col: number): void {
  const focus = () => {
    if (!view.dom.isConnected) return false;
    const table = view.dom.querySelector<HTMLElement>(`.cm-md-table-widget[data-table-from="${from}"]`);
    const cell = table?.querySelector<HTMLElement>(`.cm-md-table-cell[data-row="${row}"][data-col="${col}"]`);
    if (!cell) return false;
    cell.focus({ preventScroll: true });
    return true;
  };
  queueMicrotask(() => { if (!focus()) requestAnimationFrame(focus); });
}

function placeCellSelection(cell: HTMLElement, from: number, to: number): void {
  const selection = window.getSelection();
  if (!selection) return;
  const range = document.createRange();
  const first = cell.firstChild;
  if (!first) {
    range.selectNodeContents(cell);
  } else if (first.nodeType === Node.TEXT_NODE && cell.childNodes.length === 1) {
    const text = first as Text;
    range.setStart(text, Math.min(from, text.length));
    range.setEnd(text, Math.min(to, text.length));
  } else {
    const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
    let consumed = 0;
    let startNode: Text | null = null;
    let startOffset = 0;
    let endNode: Text | null = null;
    let endOffset = 0;
    for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
      const length = node.data.length;
      if (!startNode && from <= consumed + length) { startNode = node; startOffset = from - consumed; }
      if (!endNode && to <= consumed + length) { endNode = node; endOffset = to - consumed; break; }
      consumed += length;
    }
    if (startNode && endNode) {
      range.setStart(startNode, Math.max(0, Math.min(startOffset, startNode.data.length)));
      range.setEnd(endNode, Math.max(0, Math.min(endOffset, endNode.data.length)));
    } else {
      range.selectNodeContents(cell);
      range.collapse(false);
    }
  }
  selection.removeAllRanges();
  selection.addRange(range);
}

type TableSelectionAxis = 'row' | 'column';

interface TableSelection {
  axis: TableSelectionAxis;
  index: number;
}

interface TableDragState {
  axis: TableSelectionAxis;
  from: number;
  wasSelected: boolean;
  startX: number;
  startY: number;
  active: boolean;
  insert: number;
}

interface TableDomRefs {
  wrapper: HTMLElement;
  grid: HTMLElement;
  table: HTMLTableElement;
  head: HTMLTableSectionElement;
  body: HTMLTableSectionElement;
  rowHandles: HTMLElement;
  colHandles: HTMLElement;
  dropLine: HTMLElement;
  selectionBox: HTMLElement;
}

interface TableState {
  rows: string[][];
  aligns: TableAlign[];
  table: HTMLTableElement | null;
  tbody: HTMLTableSectionElement | null;
  composing: boolean;
  selection: TableSelection | null;
  drag: TableDragState | null;
  dom: TableDomRefs | null;
  rebuilding: boolean;
  layoutFrame: number | null;
  resizeObserver: ResizeObserver | null;
  historyCell: string | null;
}

const tableStatesByRuntime = new WeakMap<Runtime, Map<number, TableState>>();

/**
 * 同一张表格在多次装饰重建之间共用一份状态对象。
 * CodeMirror 复用部件 DOM 时会把 tile.widget 换成新建的实例，所以行数据/DOM 引用必须放在实例之外，
 * 否则旧实例上的输入监听改不到新实例的 eq 比较，打字后 DOM 会被重建、焦点丢失。
 */
function tableStateFor(runtime: Runtime, from: number, rows: string[][], aligns: TableAlign[]): TableState {
  let map = tableStatesByRuntime.get(runtime);
  if (!map) { map = new Map(); tableStatesByRuntime.set(runtime, map); }
  const existing = map.get(from);
  if (existing
    && existing.aligns.length === aligns.length && existing.aligns.every((align, index) => align === aligns[index])
    && existing.rows.length === rows.length && existing.rows.every((row, r) => row.length === rows[r].length && row.every((value, c) => value === rows[r][c]))) {
    return existing;
  }
  const state: TableState = {
    rows: rows.map(row => [...row]),
    aligns: [...aligns],
    table: null,
    tbody: null,
    composing: false,
    selection: null,
    drag: null,
    dom: null,
    rebuilding: false,
    layoutFrame: null,
    resizeObserver: null,
    historyCell: null
  };
  map.set(from, state);
  return state;
}

class TableWidget extends WidgetType {
  focusHint: TableFocusHint | null = null;
  private view: EditorView | null = null;

  constructor(readonly from: number, readonly state: TableState, readonly runtime: Runtime) {
    super();
  }

  activateCell(cell: HTMLElement) {
    if (this.runtime.activeTable && this.runtime.activeTable !== this) this.runtime.activeTable.clearActiveCell();
    this.runtime.activeTable = this;
    this.runtime.activeCell = cell;
  }

  clearActiveCell(cell?: HTMLElement) {
    if (this.runtime.activeTable !== this) return;
    if (cell && this.runtime.activeCell !== cell) return;
    this.runtime.activeTable = null;
    this.runtime.activeCell = null;
  }

  isActiveCell(cell: HTMLElement) {
    return this.runtime.activeTable === this && this.runtime.activeCell === cell && cell.isConnected && !!this.state.table?.contains(cell);
  }

  isolateCellHistory(view: EditorView, cell: HTMLElement | null) {
    const key = cell ? `${cell.dataset.row}:${cell.dataset.col}` : null;
    if (this.state.historyCell === key) return;
    this.state.historyCell = key;
    // Focus events can fire while CodeMirror is replacing widgets; defer the boundary dispatch.
    queueMicrotask(() => {
      if (view.dom.isConnected) view.dispatch({ annotations: isolateHistory.of('full') });
    });
  }

  cellHasSelection(cell: HTMLElement) {
    const offsets = cellSelectionOffsets(cell);
    return !!offsets && offsets.from !== offsets.to;
  }

  selectCellContents(cell: HTMLElement) {
    const selection = window.getSelection();
    if (!selection) return;
    const range = document.createRange();
    range.selectNodeContents(cell);
    selection.removeAllRanges();
    selection.addRange(range);
  }

  wrapCellSelection(cell: HTMLElement, before: string, after: string, view: EditorView) {
    if (cell.dataset.editing !== '1') return;
    const type = inlineTypeForMarkers(before, after);
    if (!type) return;
    const offsets = cellSelectionOffsets(cell);
    if (!offsets) return;
    const full = cell.textContent ?? '';
    const result = offsets.from === offsets.to
      ? insertEmptyInlineMark(full, offsets.from, type)
      : toggleTableCellMark(full, offsets.from, offsets.to, type);
    if (!result) return;
    cell.textContent = result.source;
    this.commitCell(cell, view);
    if (document.activeElement !== cell) cell.focus({ preventScroll: true });
    placeCellSelection(cell, result.from, result.to);
  }

  eq(other: TableWidget) {
    return other.from === this.from && other.state === this.state;
  }

  buildCell(tag: 'th' | 'td', rowIndex: number, colIndex: number): HTMLElement {
    const cell = document.createElement(tag);
    cell.className = 'cm-md-table-cell';
    cell.dataset.row = String(rowIndex);
    cell.dataset.col = String(colIndex);
    cell.dataset.editing = '0';
    cell.contentEditable = 'plaintext-only';
    cell.spellcheck = false;
    const align = this.state.aligns[colIndex];
    if (align) cell.style.textAlign = align;
    cell.innerHTML = renderInline(this.state.rows[rowIndex]?.[colIndex] ?? '');
    return cell;
  }

  buildRow(tag: 'th' | 'td', rowIndex: number): HTMLTableRowElement {
    const tr = document.createElement('tr');
    (this.state.rows[rowIndex] ?? []).forEach((_, colIndex) => tr.append(this.buildCell(tag, rowIndex, colIndex)));
    return tr;
  }

  cellAt(target: EventTarget | null): HTMLElement | null {
    return target instanceof Element ? target.closest<HTMLElement>('.cm-md-table-cell') : null;
  }

  cellPos(cell: HTMLElement) {
    return { row: Number(cell.dataset.row ?? 0), col: Number(cell.dataset.col ?? 0) };
  }

  enterEdit(cell: HTMLElement) {
    if (cell.dataset.editing === '1') return;
    const { row, col } = this.cellPos(cell);
    cell.dataset.editing = '1';
    cell.textContent = this.state.rows[row]?.[col] ?? '';
  }

  leaveEdit(cell: HTMLElement) {
    if (cell.dataset.editing !== '1') return;
    const { row, col } = this.cellPos(cell);
    cell.dataset.editing = '0';
    cell.innerHTML = renderInline(this.state.rows[row]?.[col] ?? '');
  }

  placeCaret(cell: HTMLElement, where: 'start' | 'end') {
    const selection = window.getSelection();
    if (!selection) return;
    const range = document.createRange();
    range.selectNodeContents(cell);
    range.collapse(where === 'start');
    selection.removeAllRanges();
    selection.addRange(range);
  }

  caretAtEdge(cell: HTMLElement, edge: 'start' | 'end'): boolean {
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0 || !selection.isCollapsed) return false;
    const range = selection.getRangeAt(0);
    if (!cell.contains(range.startContainer)) return false;
    const probe = document.createRange();
    probe.selectNodeContents(cell);
    probe.setEnd(range.startContainer, range.startOffset);
    const offset = probe.toString().length;
    const total = (cell.textContent ?? '').length;
    return edge === 'start' ? offset === 0 : offset >= total;
  }

  commitCell(cell: HTMLElement, view: EditorView): boolean {
    const { row, col } = this.cellPos(cell);
    const value = (cell.textContent ?? '').replace(/\u00a0/g, ' ').replace(/\r?\n/g, '<br>').trim();
    if (!this.state.rows[row] || this.state.rows[row][col] === value) return false;
    this.state.rows[row][col] = value;
    this.sync(view);
    this.scheduleLayout();
    return true;
  }

  sync(view: EditorView) {
    if (this.state.table) this.state.table.dataset.tableRows = JSON.stringify(this.state.rows);
    const doc = view.state.doc;
    if (this.from > doc.length) return;
    const start = doc.lineAt(this.from);
    let endLine = start.number;
    while (endLine + 1 <= doc.lines && /^\s*\|/.test(doc.line(endLine + 1).text)) endLine++;
    const to = doc.line(endLine).to;
    const text = serializeTable(this.state.rows, this.state.aligns);
    if (doc.sliceString(start.from, to) === text) return;
    view.dispatch({ changes: { from: start.from, to, insert: text }, annotations: tableSync.of(true) });
  }

  focusCell(view: EditorView, row: number, col: number, where: 'start' | 'end' = 'end') {
    const cell = this.state.table?.querySelector<HTMLElement>(`.cm-md-table-cell[data-row="${row}"][data-col="${col}"]`);
    if (!cell) return;
    this.enterEdit(cell);
    cell.focus();
    this.placeCaret(cell, where);
  }

  focusRelative(view: EditorView, row: number, col: number, delta: number, where: 'start' | 'end'): boolean {
    const cols = Math.max(1, this.state.rows[0]?.length ?? 0);
    const flat = row * cols + col + delta;
    if (flat < 0 || flat >= this.state.rows.length * cols) return false;
    this.focusCell(view, Math.floor(flat / cols), flat % cols, where);
    return true;
  }

  columnCount(): number {
    return Math.max(1, this.state.aligns.length, ...this.state.rows.map(row => row.length));
  }

  appendRow(view: EditorView): number {
    const cols = this.columnCount();
    this.state.rows.push(Array.from({ length: cols }, () => ''));
    const rowIndex = this.state.rows.length - 1;
    this.state.tbody?.appendChild(this.buildRow('td', rowIndex));
    this.clearSelection();
    this.renderHandles();
    this.sync(view);
    this.scheduleLayout();
    return rowIndex;
  }

  addColumn(view: EditorView): number {
    const cols = this.columnCount();
    this.state.aligns.push(null);
    this.state.rows.forEach((row, rowIndex) => {
      row.push('');
      this.state.table?.rows[rowIndex]?.appendChild(this.buildCell(rowIndex === 0 ? 'th' : 'td', rowIndex, cols));
    });
    this.clearSelection();
    this.renderHandles();
    this.sync(view);
    this.scheduleLayout();
    return cols;
  }

  rowElements(): HTMLTableRowElement[] {
    const dom = this.state.dom;
    if (!dom) return [];
    const rows: HTMLTableRowElement[] = [];
    const head = dom.head.rows[0];
    if (head) rows.push(head);
    for (const row of Array.from(dom.body.rows)) rows.push(row);
    return rows;
  }

  firstRowCells(): HTMLElement[] {
    const dom = this.state.dom;
    const head = dom?.head.rows[0];
    return head ? Array.from(head.cells) as HTMLElement[] : [];
  }

  renderHandles() {
    const dom = this.state.dom;
    if (!dom) return;
    dom.rowHandles.replaceChildren();
    dom.colHandles.replaceChildren();
    const rows = this.state.rows.length;
    const cols = this.columnCount();
    for (let index = 0; index < rows; index++) dom.rowHandles.append(this.makeHandle('row', index));
    for (let index = 0; index < cols; index++) dom.colHandles.append(this.makeHandle('column', index));
    this.applySelection();
    this.layoutHandles();
  }

  makeHandle(axis: TableSelectionAxis, index: number): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.tabIndex = -1;
    button.className = `cm-md-table-handle ${axis === 'row' ? 'cm-md-table-row-handle' : 'cm-md-table-col-handle'}`;
    button.dataset.handle = axis;
    button.dataset.index = String(index);
    if (axis === 'row') { button.dataset.row = String(index); button.dataset.col = '0'; }
    else { button.dataset.col = String(index); button.dataset.row = '0'; }
    button.setAttribute('aria-label', axis === 'row' ? `第 ${index + 1} 行` : `第 ${index + 1} 列`);
    button.setAttribute('aria-pressed', 'false');
    button.innerHTML = '<span class="cm-md-table-grip" aria-hidden="true"></span>';
    button.addEventListener('pointerdown', event => this.startHandleDrag(event, axis, index, button));
    button.addEventListener('contextmenu', () => {
      // 右键列/行手柄时先选中对应的行/列，让随后弹出的表格菜单作用在这一行/列上。
      // 不拦截冒泡，DocumentEditor 仍会从这里打开表格右键菜单。
      this.select(axis, index);
    });
    return button;
  }

  layoutHandles() {
    const dom = this.state.dom;
    if (!dom || !dom.wrapper.isConnected) return;
    const rowButtons = Array.from(dom.rowHandles.children) as HTMLElement[];
    const rowRect = dom.rowHandles.getBoundingClientRect();
    this.rowElements().forEach((row, index) => {
      const button = rowButtons[index];
      if (!button) return;
      const rect = row.getBoundingClientRect();
      button.style.top = `${Math.round(rect.top - rowRect.top)}px`;
      button.style.height = `${Math.round(rect.height)}px`;
    });
    const colButtons = Array.from(dom.colHandles.children) as HTMLElement[];
    const colRect = dom.colHandles.getBoundingClientRect();
    this.firstRowCells().forEach((cell, index) => {
      const button = colButtons[index];
      if (!button) return;
      const rect = cell.getBoundingClientRect();
      button.style.left = `${Math.round(rect.left - colRect.left)}px`;
      button.style.width = `${Math.round(rect.width)}px`;
    });
    this.layoutSelectionBox();
  }

  scheduleLayout() {
    if (this.state.layoutFrame !== null) return;
    this.state.layoutFrame = requestAnimationFrame(() => {
      this.state.layoutFrame = null;
      this.layoutHandles();
    });
  }

  select(axis: TableSelectionAxis, index: number) {
    this.state.selection = { axis, index };
    this.applySelection();
  }

  clearSelection() {
    if (!this.state.selection) return;
    this.state.selection = null;
    this.applySelection();
  }

  applySelection() {
    const dom = this.state.dom;
    if (!dom) return;
    const selection = this.state.selection;
    for (const cell of Array.from(dom.table.querySelectorAll<HTMLElement>('.cm-md-table-cell'))) {
      const row = Number(cell.dataset.row);
      const col = Number(cell.dataset.col);
      const on = !!selection && (selection.axis === 'row' ? row === selection.index : col === selection.index);
      cell.classList.toggle('cm-md-table-selected', on);
    }
    for (const handle of Array.from(dom.wrapper.querySelectorAll<HTMLElement>('.cm-md-table-handle'))) {
      const index = Number(handle.dataset.index);
      const on = !!selection && handle.dataset.handle === selection.axis && index === selection.index;
      handle.classList.toggle('is-selected', on);
      handle.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    dom.wrapper.classList.toggle('has-selection', !!selection);
    this.layoutSelectionBox();
  }

  /** 选中整行/整列时，用一层圆角描边把整块圈出来（模仿 Obsidian 的表格选中框）。 */
  layoutSelectionBox() {
    const dom = this.state.dom;
    const selection = this.state.selection;
    if (!dom) return;
    if (!selection) {
      dom.selectionBox.style.display = 'none';
      return;
    }
    const gridRect = dom.grid.getBoundingClientRect();
    const tableRect = dom.table.getBoundingClientRect();
    let left: number;
    let top: number;
    let width: number;
    let height: number;
    if (selection.axis === 'row') {
      const row = this.rowElements()[selection.index];
      if (!row) { dom.selectionBox.style.display = 'none'; return; }
      const rect = row.getBoundingClientRect();
      left = tableRect.left - gridRect.left;
      top = rect.top - gridRect.top;
      width = tableRect.width;
      height = rect.height;
    } else {
      const cell = this.firstRowCells()[selection.index];
      if (!cell) { dom.selectionBox.style.display = 'none'; return; }
      const rect = cell.getBoundingClientRect();
      left = rect.left - gridRect.left;
      top = tableRect.top - gridRect.top;
      width = rect.width;
      height = tableRect.height;
    }
    const box = dom.selectionBox;
    box.style.display = 'block';
    box.style.left = `${Math.round(left) - 1}px`;
    box.style.top = `${Math.round(top) - 1}px`;
    box.style.width = `${Math.round(width) + 2}px`;
    box.style.height = `${Math.round(height) + 2}px`;
  }

  focusSelectedHandle() {
    const dom = this.state.dom;
    const selection = this.state.selection;
    if (!dom || !selection) return;
    const handle = dom.wrapper.querySelector<HTMLElement>(`.cm-md-table-handle[data-handle="${selection.axis}"][data-index="${selection.index}"]`);
    handle?.focus({ preventScroll: true });
  }

  showDropLine(x: number, y: number, width: number, height: number) {
    const dom = this.state.dom;
    if (!dom) return;
    const line = dom.dropLine;
    line.style.display = 'block';
    line.style.left = `${Math.round(x)}px`;
    line.style.top = `${Math.round(y)}px`;
    line.style.width = `${Math.round(width)}px`;
    line.style.height = `${Math.round(height)}px`;
  }

  hideDropLine() {
    const dom = this.state.dom;
    if (dom) dom.dropLine.style.display = 'none';
  }

  startHandleDrag(event: PointerEvent, axis: TableSelectionAxis, index: number, button: HTMLButtonElement) {
    if (this.state.drag) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (!event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const pointerId = event.pointerId;
    const wasSelected = !!this.state.selection && this.state.selection.axis === axis && this.state.selection.index === index;
    this.select(axis, index);
    try { button.focus({ preventScroll: true }); } catch { button.focus(); }
    const drag: TableDragState = { axis, from: index, wasSelected, startX: event.clientX, startY: event.clientY, active: false, insert: index };
    this.state.drag = drag;
    let finished = false;
    try { button.setPointerCapture(pointerId); } catch { /* 合成事件或触摸测试没有可捕获的指针 */ }

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('pointercancel', onCancel, true);
      window.removeEventListener('blur', onBlur);
      button.removeEventListener('lostpointercapture', onLostPointerCapture);
      try {
        if (button.hasPointerCapture(pointerId)) button.releasePointerCapture(pointerId);
      } catch { /* 已释放 */ }
    };
    const finish = (commit: boolean) => {
      if (finished) return;
      finished = true;
      cleanup();
      this.state.drag = null;
      this.state.dom?.wrapper.classList.remove('is-dragging');
      document.body.style.cursor = '';
      this.hideDropLine();
      if (commit && drag.active) {
        const count = drag.axis === 'row' ? this.state.rows.length : this.columnCount();
        let final = drag.insert > drag.from ? drag.insert - 1 : drag.insert;
        final = Math.max(0, Math.min(count - 1, final));
        if (final !== drag.from && this.view) this.moveLine(this.view, drag.axis, drag.from, final);
      } else if (commit && !drag.active && drag.wasSelected) {
        this.clearSelection();
      }
    };
    const onMove = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== pointerId) return;
      // 鼠标已经松开但 pointerup 丢失时（例如在窗口外松开）结束拖动，避免永久卡在拖动状态。
      if (moveEvent.pointerType === 'mouse' && (moveEvent.buttons & 1) === 0) {
        finish(true);
        return;
      }
      const dx = moveEvent.clientX - drag.startX;
      const dy = moveEvent.clientY - drag.startY;
      if (!drag.active && Math.hypot(dx, dy) < 4) return;
      if (!drag.active) {
        drag.active = true;
        this.state.dom?.wrapper.classList.add('is-dragging');
        document.body.style.cursor = axis === 'row' ? 'grabbing' : 'ew-resize';
      }
      moveEvent.preventDefault();
      this.updateDropTarget(drag, moveEvent.clientX, moveEvent.clientY);
    };
    const onUp = (upEvent: PointerEvent) => {
      if (upEvent.pointerId === pointerId) finish(true);
    };
    const onCancel = (cancelEvent: PointerEvent) => {
      if (cancelEvent.pointerId === pointerId) finish(false);
    };
    const onBlur = () => finish(false);
    const onLostPointerCapture = (lostEvent: PointerEvent) => {
      if (lostEvent.pointerId === pointerId) finish(false);
    };

    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', onCancel, true);
    window.addEventListener('blur', onBlur);
    button.addEventListener('lostpointercapture', onLostPointerCapture);
  }

  updateDropTarget(drag: TableDragState, clientX: number, clientY: number) {
    const dom = this.state.dom;
    if (!dom) return;
    const gridRect = dom.grid.getBoundingClientRect();
    const tableRect = dom.table.getBoundingClientRect();
    if (drag.axis === 'row') {
      const rows = this.rowElements();
      let insert = rows.length;
      let edge = tableRect.bottom;
      for (let index = 0; index < rows.length; index++) {
        const rect = rows[index].getBoundingClientRect();
        if (clientY < rect.top + rect.height / 2) { insert = index; edge = rect.top; break; }
      }
      drag.insert = insert;
      const y = edge - gridRect.top;
      this.showDropLine(tableRect.left - gridRect.left, y - 1, tableRect.width, 2);
    } else {
      const cells = this.firstRowCells();
      let insert = cells.length;
      let edge = tableRect.right;
      for (let index = 0; index < cells.length; index++) {
        const rect = cells[index].getBoundingClientRect();
        if (clientX < rect.left + rect.width / 2) { insert = index; edge = rect.left; break; }
      }
      drag.insert = insert;
      const x = edge - gridRect.left;
      this.showDropLine(x - 1, tableRect.top - gridRect.top, 2, tableRect.height);
    }
  }

  moveLine(view: EditorView, axis: TableSelectionAxis, from: number, to: number) {
    if (from === to) return;
    if (axis === 'row') {
      const [moved] = this.state.rows.splice(from, 1);
      this.state.rows.splice(to, 0, moved);
    } else {
      for (const row of this.state.rows) {
        const [moved] = row.splice(from, 1);
        row.splice(to, 0, moved ?? '');
      }
      const [align] = this.state.aligns.splice(from, 1);
      this.state.aligns.splice(to, 0, align ?? null);
    }
    this.state.selection = { axis, index: to };
    this.rebuildTable(view);
  }

  deleteSelection(view: EditorView): boolean {
    const selection = this.state.selection;
    if (!selection) return false;
    if (selection.axis === 'row') {
      if (this.state.rows.length <= 1) {
        this.state.rows[0] = this.state.rows[0].map(() => '');
      } else {
        this.state.rows.splice(selection.index, 1);
      }
      this.state.selection = { axis: 'row', index: Math.min(selection.index, this.state.rows.length - 1) };
    } else {
      const cols = this.columnCount();
      if (cols <= 1) {
        for (const row of this.state.rows) row[0] = '';
      } else {
        this.state.aligns.splice(selection.index, 1);
        for (const row of this.state.rows) row.splice(selection.index, 1);
      }
      this.state.selection = { axis: 'column', index: Math.min(selection.index, Math.max(0, cols - 2)) };
    }
    this.rebuildTable(view);
    return true;
  }

  rebuildTable(view: EditorView) {
    const dom = this.state.dom;
    if (!dom) return;
    this.state.rebuilding = true;
    try {
      dom.head.replaceChildren(this.buildRow('th', 0));
      dom.body.replaceChildren(...this.state.rows.slice(1).map((_, index) => this.buildRow('td', index + 1)));
      this.renderHandles();
      this.sync(view);
      this.applySelection();
      this.layoutHandles();
      this.focusSelectedHandle();
      this.scheduleLayout();
    } finally {
      this.state.rebuilding = false;
    }
  }

  /**
   * 把 CodeMirror 的光标挪到表格之后。
   * 表格是块级部件，光标停在表格源码范围内的话，下一次输入会污染表格源码；
   * ensureAfter 时如果表格正好是文档最后一块，补一个空行当作表格后面的段落。
   */
  park(view: EditorView, ensureAfter: boolean) {
    const doc = view.state.doc;
    const start = doc.lineAt(Math.min(this.from, doc.length));
    let endLine = start.number;
    while (endLine + 1 <= doc.lines && /^\s*\|/.test(doc.line(endLine + 1).text)) endLine++;
    const tableTo = doc.line(endLine).to;
    if (tableTo < doc.length) {
      view.dispatch({ selection: { anchor: doc.line(endLine + 1).from }, annotations: tablePark.of(true) });
    } else if (ensureAfter) {
      view.dispatch({ changes: { from: tableTo, insert: '\n' }, annotations: [tableSync.of(true), tablePark.of(true)] });
      view.dispatch({ selection: { anchor: tableTo + 1 }, annotations: tablePark.of(true) });
    } else {
      view.dispatch({ selection: { anchor: tableTo }, annotations: tablePark.of(true) });
    }
  }

  insertBreak(cell: HTMLElement, view: EditorView) {
    const selection = window.getSelection();
    if (selection && selection.rangeCount > 0 && cell.contains(selection.getRangeAt(0).startContainer)) {
      const range = selection.getRangeAt(0);
      range.deleteContents();
      const node = document.createTextNode('<br>');
      range.insertNode(node);
      range.setStartAfter(node);
      range.collapse(true);
      selection.removeAllRanges();
      selection.addRange(range);
    } else {
      cell.textContent = (cell.textContent ?? '') + '<br>';
    }
    this.commitCell(cell, view);
  }

  bind(wrapper: HTMLElement, view: EditorView) {
    this.view = view;
    const setHandleHover = (row: number, col: number) => {
      for (const handle of Array.from(wrapper.querySelectorAll<HTMLElement>('.cm-md-table-handle'))) {
        const on = (handle.dataset.handle === 'row' && Number(handle.dataset.index) === row)
          || (handle.dataset.handle === 'column' && Number(handle.dataset.index) === col);
        handle.classList.toggle('is-hover', on);
      }
    };
    wrapper.addEventListener('mousemove', event => {
      const target = event.target;
      const cell = this.cellAt(target);
      const handle = target instanceof Element ? target.closest<HTMLElement>('.cm-md-table-handle') : null;
      if (cell) setHandleHover(Number(cell.dataset.row), Number(cell.dataset.col));
      else if (handle) {
        const axis = handle.dataset.handle;
        const index = Number(handle.dataset.index);
        setHandleHover(axis === 'row' ? index : -1, axis === 'column' ? index : -1);
      } else setHandleHover(-1, -1);
      const table = this.state.table;
      if (!table) return;
      const rect = table.getBoundingClientRect();
      const dx = rect.right - event.clientX;
      const dy = rect.bottom - event.clientY;
      const overControl = target instanceof Element && !!target.closest('.cm-md-table-handle,.cm-md-table-add-row,.cm-md-table-add-col');
      const nearCol = !overControl && dx <= 28 && dy >= -8;
      const nearRow = !overControl && dy <= 28 && dx >= -8;
      // 两个新增按钮的 hover 互斥：取离得最近的那条边，避免右下角同时亮起。
      wrapper.classList.toggle('cm-md-table-hover-col', nearCol && (!nearRow || dx <= dy));
      wrapper.classList.toggle('cm-md-table-hover-row', nearRow && (!nearCol || dy < dx));
    });
    wrapper.addEventListener('mouseleave', () => {
      wrapper.classList.remove('cm-md-table-hover-col', 'cm-md-table-hover-row');
      setHandleHover(-1, -1);
    });
    wrapper.addEventListener('mousedown', event => {
      if (event.button !== 0) return;
      const cell = this.cellAt(event.target);
      if (!cell) return;
      this.clearSelection();
      this.activateCell(cell);
      this.isolateCellHistory(view, cell);
      this.enterEdit(cell);
    });
    wrapper.addEventListener('contextmenu', event => {
      const cell = this.cellAt(event.target);
      if (!cell) {
        this.clearActiveCell();
        return;
      }
      this.activateCell(cell);
      if (cell.dataset.editing !== '1') {
        this.enterEdit(cell);
        this.placeCaret(cell, 'end');
      }
      if (document.activeElement !== cell) cell.focus({ preventScroll: true });
    });
    wrapper.addEventListener('focusin', event => {
      const cell = this.cellAt(event.target);
      if (!cell) return;
      this.activateCell(cell);
      this.isolateCellHistory(view, cell);
      this.clearSelection();
      if (cell.dataset.editing !== '1') {
        this.enterEdit(cell);
        this.placeCaret(cell, 'end');
      }
    });
    wrapper.addEventListener('focusout', event => {
      const cell = this.cellAt(event.target);
      if (cell) {
        if (!this.state.composing) this.leaveEdit(cell);
        this.clearActiveCell(cell);
        this.isolateCellHistory(view, null);
        return;
      }
      if (this.state.rebuilding) return;
      const related = event.relatedTarget as Node | null;
      if (related && wrapper.contains(related)) return;
      this.clearSelection();
    });
    wrapper.addEventListener('compositionstart', () => { this.state.composing = true; });
    wrapper.addEventListener('compositionend', event => {
      this.state.composing = false;
      const cell = this.cellAt(event.target);
      if (!cell) return;
      this.commitCell(cell, view);
      if (document.activeElement !== cell) this.leaveEdit(cell);
    });
    wrapper.addEventListener('input', event => {
      const cell = this.cellAt(event.target);
      if (!cell || this.state.composing) return;
      this.commitCell(cell, view);
    });
    wrapper.addEventListener('keydown', event => {
      if (event.isComposing || event.keyCode === 229 || this.state.composing) return;
      const cell = this.cellAt(event.target);
      if (!cell) {
        if (!this.state.selection) return;
        if (event.key === 'Delete' || event.key === 'Backspace') {
          event.preventDefault();
          event.stopPropagation();
          this.deleteSelection(view);
          return;
        }
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          this.clearSelection();
          this.park(view, false);
          view.focus();
        }
        return;
      }
      // 单元格是 contenteditable，所有按键都归单元格自己处理（包括浏览器原生的全选/复制/粘贴），
      // 不能再冒泡给 CodeMirror 的键盘映射，否则 Ctrl+A 之类会把光标抢回文档。
      event.stopPropagation();
      const { row, col } = this.cellPos(cell);
      const mod = event.ctrlKey || event.metaKey;
      if (mod && !event.altKey && !event.shiftKey && (event.key.toLowerCase() === 'b' || event.key.toLowerCase() === 'i')) {
        event.preventDefault();
        const marker = event.key.toLowerCase() === 'b' ? '**' : '*';
        this.wrapCellSelection(cell, marker, marker, view);
        return;
      }
      if (mod && event.key.toLowerCase() === 'a') {
        // Chromium 的「全选」会跑到外层 contenteditable（.cm-content）并把焦点抢走，这里只在单元格内全选。
        event.preventDefault();
        const selection = window.getSelection();
        if (selection) {
          const range = document.createRange();
          range.selectNodeContents(cell);
          selection.removeAllRanges();
          selection.addRange(range);
        }
        return;
      }
      if (mod && (event.key.toLowerCase() === 'z' || event.key.toLowerCase() === 'y')) {
        event.preventDefault();
        event.stopPropagation();
        this.commitCell(cell, view);
        const from = this.from;
        if (event.key.toLowerCase() === 'y' || event.shiftKey) redo(view); else undo(view);
        restoreTableCellFocus(view, from, row, col);
        return;
      }
      if (event.key === 'Tab') {
        event.preventDefault();
        event.stopPropagation();
        this.commitCell(cell, view);
        if (event.shiftKey) this.focusRelative(view, row, col, -1, 'end');
        else if (!this.focusRelative(view, row, col, 1, 'end')) {
          const newRow = this.appendRow(view);
          this.focusCell(view, newRow, 0, 'end');
        }
        return;
      }
      if (event.key === 'Enter') {
        event.preventDefault();
        event.stopPropagation();
        this.commitCell(cell, view);
        if (event.shiftKey) { this.insertBreak(cell, view); return; }
        if (row + 1 < this.state.rows.length) this.focusCell(view, row + 1, col, 'end');
        else if (col + 1 >= this.columnCount()) {
          cell.blur();
          this.park(view, true);
          view.focus();
        } else {
          const newRow = this.appendRow(view);
          this.focusCell(view, newRow, col, 'end');
        }
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        this.commitCell(cell, view);
        cell.blur();
        this.park(view, true);
        view.focus();
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        event.stopPropagation();
        this.commitCell(cell, view);
        if (row > 0) this.focusCell(view, row - 1, col, 'end');
        return;
      }
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        event.stopPropagation();
        this.commitCell(cell, view);
        if (row + 1 < this.state.rows.length) this.focusCell(view, row + 1, col, 'end');
        return;
      }
      if (event.key === 'ArrowLeft' && this.caretAtEdge(cell, 'start')) {
        if (this.focusRelative(view, row, col, -1, 'end')) {
          event.preventDefault();
          event.stopPropagation();
          this.commitCell(cell, view);
        }
        return;
      }
      if (event.key === 'ArrowRight' && this.caretAtEdge(cell, 'end')) {
        if (this.focusRelative(view, row, col, 1, 'start')) {
          event.preventDefault();
          event.stopPropagation();
          this.commitCell(cell, view);
        }
      }
    });
  }

  applyFocusHint(view: EditorView) {
    const hint = this.focusHint;
    this.focusHint = null;
    if (!hint) return;
    const doc = view.state.doc;
    const start = doc.lineAt(Math.min(this.from, doc.length));
    let endLine = start.number;
    while (endLine + 1 <= doc.lines && /^\s*\|/.test(doc.line(endLine + 1).text)) endLine++;
    const tableTo = doc.line(endLine).to;
    // 表格始终是部件显示，光标不能留在表格源码范围内，否则后续按键会落进源码行。
    const head = view.state.selection.main.head;
    if (head >= start.from && head <= tableTo) this.park(view, false);
    if (!hint.autoRow) {
      this.focusCell(view, hint.row, hint.col, 'end');
      return;
    }
    const after = endLine + 1 <= doc.lines ? doc.line(endLine + 1) : null;
    const cols = this.columnCount();
    this.state.rows.push(Array.from({ length: cols }, () => ''));
    const rowIndex = this.state.rows.length - 1;
    this.state.tbody?.appendChild(this.buildRow('td', rowIndex));
    this.renderHandles();
    let to = tableTo;
    if (after && after.text === '' && after.from === tableTo + 1) to = after.to;
    const text = serializeTable(this.state.rows, this.state.aligns);
    view.dispatch({ changes: { from: start.from, to, insert: text }, annotations: tableSync.of(true) });
    this.focusCell(view, rowIndex, Math.min(hint.col, cols - 1), 'end');
    this.scheduleLayout();
  }

  toDOM(view: EditorView) {
    this.view = view;
    const wrapper = document.createElement('div');
    wrapper.className = 'cm-md-table-widget-wrap';
    // 部件整体不可编辑，只有单元格自己是独立的编辑宿主：
    // 否则外层 .cm-content 也是 contenteditable，Ctrl+A / 退格等会越出单元格作用到整个文档。
    wrapper.contentEditable = 'false';
    const grid = document.createElement('div');
    grid.className = 'cm-md-table-grid';
    const colHandles = document.createElement('div');
    colHandles.className = 'cm-md-table-col-handles';
    const rowHandles = document.createElement('div');
    rowHandles.className = 'cm-md-table-row-handles';
    const table = document.createElement('table');
    table.className = 'cm-md-table-widget';
    table.dataset.tableFrom = String(this.from);
    table.dataset.tableRows = JSON.stringify(this.state.rows);
    const head = document.createElement('thead');
    const body = document.createElement('tbody');
    head.append(this.buildRow('th', 0));
    this.state.rows.slice(1).forEach((_, index) => body.append(this.buildRow('td', index + 1)));
    table.append(head, body);
    const addRow = document.createElement('button');
    addRow.type = 'button';
    addRow.className = 'cm-md-table-add-row';
    addRow.setAttribute('aria-label', '在下方新增行');
    addRow.textContent = '+';
    addRow.addEventListener('mousedown', event => event.preventDefault());
    addRow.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      const row = this.appendRow(view);
      this.focusCell(view, row, 0, 'end');
    });
    const addCol = document.createElement('button');
    addCol.type = 'button';
    addCol.className = 'cm-md-table-add-col';
    addCol.setAttribute('aria-label', '在右侧新增列');
    addCol.textContent = '+';
    addCol.addEventListener('mousedown', event => event.preventDefault());
    addCol.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      this.addColumn(view);
    });
    const corner = document.createElement('span');
    corner.className = 'cm-md-table-corner';
    const selectionBox = document.createElement('div');
    selectionBox.className = 'cm-md-table-selection-box';
    const dropLine = document.createElement('div');
    dropLine.className = 'cm-md-table-drop-line';
    grid.append(colHandles, rowHandles, table, addCol, addRow, corner, selectionBox, dropLine);
    wrapper.append(grid);
    this.state.table = table;
    this.state.tbody = body;
    this.state.dom = { wrapper, grid, table, head, body, rowHandles, colHandles, dropLine, selectionBox };
    this.state.resizeObserver?.disconnect();
    const observer = new ResizeObserver(() => this.layoutHandles());
    observer.observe(table);
    this.state.resizeObserver = observer;
    this.bind(wrapper, view);
    this.renderHandles();
    queueMicrotask(() => {
      if (!wrapper.isConnected) return;
      this.layoutHandles();
      if (this.state.selection) this.focusSelectedHandle();
    });
    if (this.focusHint) {
      queueMicrotask(() => {
        if (view.dom.isConnected) this.applyFocusHint(view);
      });
    }
    return wrapper;
  }

  destroy(wrapper: HTMLElement) {
    const activeCell = this.runtime.activeCell;
    if (activeCell && wrapper.contains(activeCell)) {
      const offsets = cellSelectionOffsets(activeCell);
      const pending = {
        rowsKey: JSON.stringify(this.state.rows),
        from: this.from,
        row: Number(activeCell.dataset.row ?? 0),
        col: Number(activeCell.dataset.col ?? 0),
        start: offsets?.from ?? 0,
        end: offsets?.to ?? 0
      };
      const view = this.runtime.view;
      this.runtime.activeTable = null;
      this.runtime.activeCell = null;
      // 保存补锚点等外部改动可能挪动表格位置并重建部件；更新结束后把焦点还给原单元格。
      queueMicrotask(() => {
        if (!view?.dom.isConnected) return;
        const tables = Array.from(view.dom.querySelectorAll<HTMLElement>('.cm-md-table-widget'))
          .filter(table => table.dataset.tableRows === pending.rowsKey)
          .sort((a, b) => Math.abs(Number(a.dataset.tableFrom) - pending.from) - Math.abs(Number(b.dataset.tableFrom) - pending.from));
        const cell = tables[0]?.querySelector<HTMLElement>(`.cm-md-table-cell[data-row="${pending.row}"][data-col="${pending.col}"]`);
        if (!cell) return;
        cell.focus({ preventScroll: true });
        placeCellSelection(cell, pending.start, pending.end);
      });
    }
    const state = this.state;
    if (state.dom?.wrapper !== wrapper) return;
    state.resizeObserver?.disconnect();
    if (state.layoutFrame !== null) cancelAnimationFrame(state.layoutFrame);
    state.resizeObserver = state.layoutFrame = null;
    state.dom = state.table = state.tbody = null;
    state.drag = null;
    state.composing = false;
  }

  ignoreEvent() { return true; }
}

class EmbedWidget extends WidgetType {
  constructor(readonly kind: string, readonly attrs: Record<string, string>, readonly from: number, readonly runtime: Runtime) { super(); }
  eq(other: EmbedWidget) { return other.kind === this.kind && other.from === this.from && JSON.stringify(other.attrs) === JSON.stringify(this.attrs); }
  toDOM(view: EditorView) {
    const callbacks = this.runtime.getCallbacks();
    const meta = EMBED_LABELS[this.kind] ?? { icon: '◇', label: this.kind };
    const box = document.createElement('div');
    box.className = `cm-md-embed cm-md-embed-${this.kind}`;
    let title = meta.label;
    if (this.kind === 'childDocument' && this.attrs.documentId) title = callbacks.resolveDocumentTitle?.(this.attrs.documentId) ?? '文档不可访问';
    if (this.kind === 'habitDefinitionReference' && this.attrs.habitId) title = callbacks.resolveHabitTitle?.(this.attrs.habitId) ?? '习惯定义已删除';
    box.innerHTML = `<span class="cm-md-embed-icon">${meta.icon}</span><span class="cm-md-embed-title">${escapeHtml(title)}</span>`;
    box.addEventListener('mousedown', event => {
      event.preventDefault();
      view.dispatch({ selection: { anchor: Math.min(this.from + 1, view.state.doc.length) }, scrollIntoView: true });
      view.focus();
    });
    return box;
  }
  ignoreEvent() { return true; }
}

class EmptyPlanWidget extends WidgetType {
  constructor(readonly insertAt: number) { super(); }
  eq(other: EmptyPlanWidget) { return other.insertAt === this.insertAt; }
  toDOM(view: EditorView) {
    const box = document.createElement('div');
    box.className = 'cm-md-empty-plan';
    box.textContent = '＋ 新建计划事项';
    box.addEventListener('mousedown', event => {
      event.preventDefault();
      const insert = '\n- [ ] ';
      view.dispatch({ changes: { from: this.insertAt, insert }, selection: { anchor: this.insertAt + insert.length }, scrollIntoView: true });
      view.focus();
    });
    return box;
  }
  ignoreEvent() { return true; }
}

interface FenceState {
  kind: string;
  name: string;
  attrs: string;
  openLine: number;
  innerLines: number[];
}

interface TableBuildOptions {
  /** 把焦点交给光标所在/紧随其后的表格单元格。 */
  focusCell?: boolean;
  /** 回车结束分隔行后：在表格末尾追加一行并把焦点放进去。 */
  autoRow?: boolean;
  /** 正在敲这张表的源码（表头/分隔行）时保持源码显示，不切换成表格。 */
  sourceFrom?: number;
}

function tableBlockAt(state: EditorState, lineNo: number): { start: number; end: number } | null {
  const doc = state.doc;
  if (lineNo < 1 || lineNo > doc.lines || !/^\s*\|/.test(doc.line(lineNo).text)) return null;
  let start = lineNo;
  while (start > 1 && /^\s*\|/.test(doc.line(start - 1).text)) start--;
  let end = start;
  while (end + 1 <= doc.lines && /^\s*\|/.test(doc.line(end + 1).text)) end++;
  return { start, end };
}

function validTableBlockAt(state: EditorState, lineNo: number): { start: number; end: number } | null {
  const block = tableBlockAt(state, lineNo);
  if (!block || block.start + 1 > block.end) return null;
  return isSeparatorRow(state.doc.line(block.start + 1).text) ? block : null;
}

function buildDecorations(state: EditorState, runtime: Runtime, options: TableBuildOptions = {}): { decorations: DecorationSet; atomic: DecorationSet; pending: TableWidget | null } {
  const doc = state.doc;
  const active = selectionLines(state);
  const tree = syntaxTree(state);
  const callbacks = runtime.getCallbacks();
  const touches: Touch[] = [];
  const atomicTouches: { from: number; to: number }[] = [];
  const lineClasses = new Map<number, Set<string>>();
  const liveTables = new Set<number>();
  const handled: [number, number][] = [];
  const blockRanges: [number, number][] = [];
  let pending: TableWidget | null = null;
  const addClass = (lineNo: number, name: string) => {
    let set = lineClasses.get(lineNo);
    if (!set) { set = new Set(); lineClasses.set(lineNo, set); }
    set.add(name);
  };
  const addMark = (from: number, to: number, className: string) => {
    if (to > from) touches.push({ from, to, decoration: Decoration.mark({ class: className }) });
  };
  const addReplace = (from: number, to: number, decoration: Decoration) => {
    touches.push({ from, to, decoration });
    // 只有替换装饰参与原子范围：光标不会跑进隐藏的标记/锚点/部件内部。
    if (to > from) atomicTouches.push({ from, to });
  };
  const lineActive = (lineNo: number) => active.has(lineNo);

  const processTaskLine = (lineNo: number, inPlan: boolean, parsed = parseTaskLine(doc.line(lineNo).text)) => {
    if (!parsed?.hasCheckbox) return false;
    const line = doc.line(lineNo);
    const prefixStart = line.from + parsed.indent.length;
    const prefixEnd = line.from + parsed.prefixEnd;
    const checkboxFrom = line.from + parsed.checkbox!.from;
    const taskId = parsed.anchor?.taskId ?? null;
    if (parsed.anchor) {
      const idFrom = line.from + parsed.titleTo;
      handled.push([idFrom, line.to]);
      // `^t=<taskId>` 是数据锚点，光标行也不显示，避免用户把字打到它后面。
      addReplace(idFrom, line.to, hiddenMark);
    }
    const snapshot = taskId ? callbacks.resolveTask?.(taskId) : undefined;
    const checked = taskId ? snapshot?.completed ?? parsed.checkbox!.checked : parsed.checkbox!.checked;
    const disabled = !!taskId && !snapshot;
    handled.push([prefixStart, prefixEnd]);
    const widget = new CheckboxWidget(checked, taskId, disabled, checkboxFrom, runtime, line.from + parsed.titleFrom, line.from, line.to);
    addReplace(prefixStart, prefixEnd, Decoration.replace({ widget }));
    addClass(lineNo, 'cm-md-task-line');
    if (inPlan) { addClass(lineNo, 'cm-plan-line'); if (snapshot?.habitId) addClass(lineNo, 'cm-md-habit-line'); }
    if (checked) addClass(lineNo, 'cm-md-task-done');
    return true;
  };

  const finishFence = (state: FenceState, closeLine: number) => {
    const open = doc.line(state.openLine);
    const close = doc.line(closeLine);
    const kind = state.kind;
    const activeInside = lineActive(state.openLine) || lineActive(closeLine) || state.innerLines.some(lineActive);
    const fenceAttrs = parseAttrValues(state.attrs);
    if (kind === 'plan' && fenceAttrs.presentation === 'table' && !activeInside && close) {
      const taskIds = state.innerLines.map(n => parseTaskLine(doc.line(n).text)?.anchor?.taskId).filter((id): id is string => !!id);
      const widget = new PlanTableWidget(open.from, close.to, String(fenceAttrs.groupId ?? ''), fenceAttrs, taskIds, runtime.getCallbacks().unavailableTaskIds ?? [], runtime);
      addReplace(open.from, close.to, Decoration.replace({ widget, block: true }));
      handled.push([open.from, close.to]);
      blockRanges.push([open.from, close.to]);
      return;
    }
    if (ATOM_FENCES.has(kind) && state.innerLines.length === 0) {
      if (!activeInside && close) {
        const from = open.from;
        const to = close.to;
        const widget = new EmbedWidget(kind, parseAttrs(state.attrs), from, runtime);
        addReplace(from, to, Decoration.replace({ widget, block: true }));
        handled.push([from, to]);
        blockRanges.push([from, to]);
        return;
      }
      for (const lineNo of [state.openLine, closeLine]) {
        const line = doc.line(lineNo);
        handled.push([line.from, line.to]);
        if (lineActive(lineNo)) addMark(line.from, line.to, 'cm-md-mark');
      }
      return;
    }
    const empty = kind === 'plan' && state.innerLines.length === 0;
    if (empty && !activeInside) {
      const from = open.from;
      const to = close.to;
      addReplace(from, to, Decoration.replace({ widget: new EmptyPlanWidget(open.to), block: true }));
      handled.push([from, to]);
      blockRanges.push([from, to]);
      return;
    }
    for (const lineNo of [state.openLine, closeLine]) {
      if (!lineNo) continue;
      const line = doc.line(lineNo);
      handled.push([line.from, line.to]);
      if (empty || lineActive(lineNo)) {
        addMark(line.from, line.to, 'cm-md-mark');
        addClass(lineNo, 'cm-md-fence');
      } else {
        addReplace(line.from, line.to, hiddenMark);
        addClass(lineNo, 'cm-md-fence-hidden');
      }
    }
    if (kind === 'plan' && state.innerLines.length) {
      state.innerLines.forEach((lineNo, index) => {
        addClass(lineNo, 'cm-plan-line');
        if (index === 0) addClass(lineNo, 'cm-plan-first');
        if (index === state.innerLines.length - 1) addClass(lineNo, 'cm-plan-last');
      });
    }
  };

  const fenceStack: FenceState[] = [];
  let code: { char: string; length: number; openLine: number; language: string; inner: string[] } | null = null;
  let lineNo = 1;
  while (lineNo <= doc.lines) {
    const line = doc.line(lineNo);
    const text = line.text;

    if (code) {
      const closing = new RegExp('^\\s*' + (code.char === '`' ? '`' : '~') + '{' + code.length + ',}\\s*$').test(text);
      code.inner.push(text);
      if (closing) {
        const endLine = lineNo;
        let blockActive = false;
        for (let n = code.openLine; n <= endLine; n++) if (lineActive(n)) blockActive = true;
        const from = doc.line(code.openLine).from;
        const to = line.to;
        if (blockActive) {
          for (let n = code.openLine; n <= endLine; n++) {
            const blockLine = doc.line(n);
            handled.push([blockLine.from, blockLine.to]);
            addClass(n, 'cm-md-code-line');
            if (n === code.openLine || n === endLine) addClass(n, 'cm-md-code-fence');
          }
        } else {
          const body = code.inner.slice(0, -1).join('\n');
          const widget = new CodeBlockWidget(body, code.language, from);
          addReplace(from, to, Decoration.replace({ widget, block: true }));
          handled.push([from, to]);
          blockRanges.push([from, to]);
        }
        code = null;
        lineNo++;
        continue;
      }
      lineNo++;
      continue;
    }

    if (!fenceStack.length) {
      const open = /^\s*(`{3,}|~{3,})\s*(\S*)\s*$/.exec(text);
      if (open) {
        code = { char: open[1][0], length: open[1].length, openLine: lineNo, language: open[2], inner: [] };
        lineNo++;
        continue;
      }
    }

    const fenceOpen = /^:::\s*(\S+)(.*)$/.exec(text);
    if (fenceStack.length) {
      if (/^:::\s*$/.test(text)) {
        const state = fenceStack.pop()!;
        finishFence(state, lineNo);
        lineNo++;
        continue;
      }
      if (fenceOpen) {
        const kind = NAMED_FENCES[fenceOpen[1]] ?? fenceOpen[1];
        fenceStack.push({ kind, name: fenceOpen[1], attrs: fenceOpen[2] ?? '', openLine: lineNo, innerLines: [] });
        lineNo++;
        continue;
      }
      const top = fenceStack[fenceStack.length - 1];
      top.innerLines.push(lineNo);
      if (top.kind === 'plan') {
        processTaskLine(lineNo, true);
        lineNo++;
        continue;
      }
    } else if (fenceOpen) {
      const kind = NAMED_FENCES[fenceOpen[1]] ?? fenceOpen[1];
      fenceStack.push({ kind, name: fenceOpen[1], attrs: fenceOpen[2] ?? '', openLine: lineNo, innerLines: [] });
      lineNo++;
      continue;
    }

    // 分割线
    if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(text)) {
      handled.push([line.from, line.to]);
      addClass(lineNo, 'cm-md-hr-line');
      if (lineActive(lineNo)) addMark(line.from, line.to, 'cm-md-mark');
      else addReplace(line.from, line.to, Decoration.replace({ widget: new HrWidget() }));
      lineNo++;
      continue;
    }

    // 引用 / 标注
    const calloutLine = parseCalloutLine(text);
    if (calloutLine) {
      let end = lineNo;
      while (end + 1 <= doc.lines) {
        const nextLine = doc.line(end + 1);
        if (!/^[ \t]*>/.test(nextLine.text)) break;
        if (parseCalloutLine(nextLine.text)) break;
        end++;
      }
      let blockActive = false;
      for (let n = lineNo; n <= end; n++) if (lineActive(n)) { blockActive = true; break; }
      const calloutAttrs: CalloutAttrs = calloutLine.header;
      const typeClass = `cm-md-callout-type-${calloutDefinition(calloutAttrs.type).type}`;
      if (!blockActive) {
        const bodyLines: string[] = [];
        const bodyCursors: number[] = [];
        for (let n = lineNo + 1; n <= end; n++) {
          const bodyLine = doc.line(n);
          const quote = /^([ \t]*>)[ \t]?/.exec(bodyLine.text);
          const prefixLength = quote?.[0].length ?? 0;
          bodyCursors.push(bodyLine.from + prefixLength);
          bodyLines.push(bodyLine.text.slice(prefixLength));
        }
        const widget = new CalloutWidget(calloutAttrs, bodyLines, bodyCursors, line.from, line.to);
        addReplace(line.from, doc.line(end).to, Decoration.replace({ widget, block: true }));
        handled.push([line.from, doc.line(end).to]);
        blockRanges.push([line.from, doc.line(end).to]);
        lineNo = end + 1;
        continue;
      }
      addClass(lineNo, 'cm-md-callout');
      addClass(lineNo, 'cm-md-callout-head');
      addClass(lineNo, typeClass);
      if (lineActive(lineNo)) {
        // 光标进入标注名所在行时露出 `[!type] title` 源码，类型和标题可以像 Obsidian 一样直接编辑。
        const prefixLength = calloutLine.prefix.length;
        handled.push([line.from, line.from + prefixLength]);
        addReplace(line.from, line.from + prefixLength, hiddenMark);
        addClass(lineNo, 'cm-md-callout-source');
      } else {
        handled.push([line.from, line.to]);
        addReplace(line.from, line.to, Decoration.replace({ widget: new CalloutHeaderWidget(calloutAttrs, line.from) }));
      }
      for (let next = lineNo + 1; next <= end; next++) {
        const bodyLine = doc.line(next);
        const quote = /^([ \t]*>)[ \t]?/.exec(bodyLine.text);
        if (quote) {
          handled.push([bodyLine.from, bodyLine.from + quote[0].length]);
          addReplace(bodyLine.from, bodyLine.from + quote[0].length, hiddenMark);
        }
        addClass(next, 'cm-md-callout');
        addClass(next, 'cm-md-callout-line');
        addClass(next, typeClass);
      }
      lineNo = end + 1;
      continue;
    }

    // 表格
    if (/^\s*\|/.test(text)) {
      let end = lineNo;
      while (end + 1 <= doc.lines && /^\s*\|/.test(doc.line(end + 1).text)) end++;
      const sepLine = lineNo + 1 <= end ? doc.line(lineNo + 1) : null;
      const valid = !!sepLine && isSeparatorRow(sepLine.text);
      const from = doc.line(lineNo).from;
      const to = doc.line(end).to;
      // 与 Obsidian Live Preview 一致：合法的表格始终显示为可编辑表格（光标在里面也不退回源码），
      // 只有还没敲完、或用户正在这张表的源码行上打字时才显示 Markdown 行。
      const typingSource = valid && options.sourceFrom === from;
      if (!valid || typingSource) {
        for (let n = lineNo; n <= end; n++) {
          const tableLine = doc.line(n);
          handled.push([tableLine.from, tableLine.to]);
          addClass(n, 'cm-md-table-edit');
          if (lineActive(n)) addMark(tableLine.from, tableLine.to, 'cm-md-table-source');
        }
      } else {
        const rawLines = Array.from({ length: end - lineNo + 1 }, (_, index) => doc.line(lineNo + index).text);
        const { rows, aligns } = parseTableLines(rawLines);
        liveTables.add(from);
        const widget = new TableWidget(from, tableStateFor(runtime, from, rows, aligns), runtime);
        if (options.focusCell && state.selection.main.empty) {
          const head = state.selection.main.head;
          const headLine = doc.lineAt(head);
          const width = Math.max(1, rows[0]?.length ?? 0);
          if (head >= from && head <= to) {
            const lineIndex = headLine.number - lineNo;
            // rows[0] 是表头，源文本第 2 行是分隔行，正文行从源文本第 3 行开始对应 rows[1]。
            const rowIndex = lineIndex <= 1 ? 0 : lineIndex - 1;
            widget.focusHint = {
              row: Math.min(rowIndex, rows.length - 1),
              col: Math.min(tableColumnAt(headLine.text, head - headLine.from), width - 1)
            };
          } else if (options.autoRow && headLine.number === end + 1 && headLine.text === '' && head === headLine.from) {
            widget.focusHint = { row: rows.length, col: 0, autoRow: true };
          }
          if (widget.focusHint) pending = widget;
        }
        addReplace(from, to, Decoration.replace({ widget, block: true }));
        handled.push([from, to]);
        blockRanges.push([from, to]);
      }
      lineNo = end + 1;
      continue;
    }

    const parsedLine = parseTaskLine(text);
    if (processTaskLine(lineNo, false, parsedLine)) { lineNo++; continue; }

    // 普通无序列表；有序列表序号保留源码文本。
    if (parsedLine?.hasListMarker && !parsedLine.hasCheckbox && parsedLine.markerKind === 'bullet') {
      const markerStart = line.from + parsedLine.indent.length;
      const markerEnd = line.from + parsedLine.prefixEnd;
      handled.push([markerStart, markerEnd]);
      if (lineActive(lineNo)) addMark(markerStart, markerEnd, 'cm-md-list-mark');
      else addReplace(markerStart, markerEnd, Decoration.replace({ widget: new BulletWidget() }));
      addClass(lineNo, 'cm-md-list-line');
    }

    lineNo++;
  }

  // 当前行的临时行内预览：标准语法树无法表示未闭合标记，只在光标所在行补全，
  // 不改变源文本，也不把不完整 Markdown 当作全局语义。补全的标记始终可见，
  // 完整格式化仍由下面的语法树与原子范围接管。
  const suppressedInline = new Set<string>();
  const previewLines = new Set<number>();
  for (const range of state.selection.ranges) previewLines.add(doc.lineAt(range.head).number);
  for (const lineNo of previewLines) {
    const line = doc.line(lineNo);
    if (!/[*_~=]/.test(line.text)) continue;
    if (blockRanges.some(([from, to]) => line.from >= from && line.to <= to)) continue;
    const existing: ExistingInlineSpan[] = [];
    const masks: InlineMask[] = [];
    tree.iterate({
      from: line.from,
      to: line.to,
      enter: node => {
        if (INLINE_FORMAT_MASK_NODES.has(node.name)) {
          const from = Math.max(node.from, line.from) - line.from;
          const to = Math.min(node.to, line.to) - line.from;
          if (to > from) masks.push({ from, to });
          return false;
        }
        const kind = INLINE_FORMAT_NODE_KIND[node.name];
        if (!kind) return undefined;
        if (node.from < line.from || node.to > line.to) return undefined;
        const markerName = INLINE_FORMAT_NODE_MARK[node.name];
        const first = node.node.firstChild;
        const last = node.node.lastChild;
        if (first && last && first.name === markerName && last.name === markerName) {
          existing.push({
            kind,
            from: node.from - line.from,
            to: node.to - line.from,
            openFrom: first.from - line.from,
            openTo: first.to - line.from,
            closeFrom: last.from - line.from,
            closeTo: last.to - line.from
          });
        }
        return undefined;
      }
    });
    const live = findLiveInlineSpans(line.text, existing, masks);
    for (const span of live.spans) {
      for (const kind of span.kinds) addMark(line.from + span.from, line.from + span.to, LIVE_INLINE_CLASSES[kind]);
      addMark(line.from + span.openFrom, line.from + span.openTo, INLINE_MARK_CLASS);
      if (span.closeFrom !== null && span.closeTo !== null) addMark(line.from + span.closeFrom, line.from + span.closeTo, INLINE_MARK_CLASS);
    }
    for (const span of live.suppress) {
      suppressedInline.add(`${INLINE_FORMAT_KIND_NODE[span.kind]}:${line.from + span.from}:${line.from + span.to}`);
    }
  }

  // 语法树装饰：整篇计算（StateField 里的块级装饰不支持按视口裁剪的 ViewPlugin）。
  tree.iterate({
      from: 0,
      to: doc.length,
      enter: node => {
        const name = node.name;
        const nFrom = node.from;
        const nTo = node.to;
        if (insideRanges(blockRanges, nFrom, nTo)) return false;
        if (name === 'Document') return undefined;
        if (suppressedInline.has(`${name}:${nFrom}:${nTo}`)) return false;
        // 投影是「一行一块」，但 CommonMark 会把连续行当成同一段；跨行的行内标记一律不认。
        if (['StrongEmphasis', 'Emphasis', 'Strikethrough', 'Highlight', 'InlineCode', 'Link', 'Image'].includes(name)
          && doc.lineAt(nFrom).number !== doc.lineAt(Math.max(nFrom, nTo - 1)).number) return false;
        if (name === 'Image') {
          if (overlaps(handled, nFrom, nTo)) return false;
          const widthSuffix = /^\{width=\d+\}/.exec(doc.sliceString(nTo, Math.min(doc.length, nTo + 24)));
          const fullTo = nTo + (widthSuffix?.[0].length ?? 0);
          const raw = doc.sliceString(nFrom, fullTo);
          const parsed = parseImageText(raw);
          if (!parsed) return false;
          // 图片（尤其是 data URL 内嵌图）始终以部件显示，避免光标停在图片行时把整段 base64 当源码露出。
          const width = parsed.width && Number.isFinite(Number(parsed.width)) ? Number(parsed.width) : null;
          addReplace(nFrom, fullTo, Decoration.replace({ widget: new ImageWidget(parsed.src, parsed.alt, parsed.title ?? '', width, nFrom, fullTo, raw) }));
          return false;
        }
        if (name === 'Blockquote') {
          const first = doc.lineAt(nFrom).number;
          const last = doc.lineAt(nTo).number;
          for (let n = first; n <= last; n++) addClass(n, 'cm-md-quote');
          return undefined;
        }
        if (HEADING_CLASSES[name]) {
          const line = doc.lineAt(nFrom);
          addClass(line.number, HEADING_CLASSES[name]);
          return undefined;
        }
        if (name === 'Link') {
          if (overlaps(handled, nFrom, nTo)) return false;
          const raw = doc.sliceString(nFrom, nTo);
          if (/^\[!.+\]$/.test(raw)) return false;
          addMark(nFrom, nTo, 'cm-md-link');
          return undefined;
        }
        if (MARK_NODES[name]) {
          if (overlaps(handled, nFrom, nTo)) return true;
          addMark(nFrom, nTo, MARK_NODES[name]);
          return undefined;
        }
        if (name === 'Escape') {
          if (overlaps(handled, nFrom, nTo)) return false;
          // 反斜杠只是字面转义的语法标记：非活动行收起，光标所在行按源码方式露出。
          if (active.has(doc.lineAt(nFrom).number)) addMark(nFrom, nFrom + 1, 'cm-md-mark');
          else addReplace(nFrom, nFrom + 1, hiddenMark);
          return false;
        }
        if (HIDDEN_MARKS.has(name)) {
          if (overlaps(handled, nFrom, nTo)) return false;
          let end = nTo;
          if ((name === 'QuoteMark' || name === 'HeaderMark') && doc.sliceString(end, end + 1) === ' ') end += 1;
          const first = doc.lineAt(nFrom).number;
          const last = doc.lineAt(end).number;
          const parent = node.node.parent;
          const inlineParent = parent && INLINE_MARK_PARENTS.has(parent.name) ? parent : null;
          // 未闭合的零散标记不是 EmphasisMark/CodeMark，由上面的行内预览补全；
          // 已闭合格式的分隔符在整个格式区间（含两侧边界）被触及、选中时露出，便于逐字符编辑。
          let reveal = false;
          if (inlineParent) {
            reveal = state.selection.ranges.some(range => range.from <= inlineParent.to && range.to >= inlineParent.from);
          } else {
            for (let n = first; n <= last; n++) if (active.has(n)) { reveal = true; break; }
          }
          if (reveal) addMark(nFrom, end, inlineParent ? INLINE_MARK_CLASS : 'cm-md-mark');
          else if (end > nFrom) addReplace(nFrom, end, hiddenMark);
          return false;
        }
        return undefined;
      }
  });

  const tables = tableStatesByRuntime.get(runtime);
  if (tables) for (const pos of tables.keys()) if (!liveTables.has(pos)) tables.delete(pos);
  for (const [lineNumber, set] of lineClasses) {
    const line = doc.line(lineNumber);
    touches.push({ from: line.from, to: line.from, decoration: Decoration.line({ class: [...set].join(' ') }) });
  }
  touches.sort((a, b) => a.from - b.from || a.to - b.to);
  atomicTouches.sort((a, b) => a.from - b.from || a.to - b.to);
  const atomicMark = Decoration.replace({});
  return {
    decorations: Decoration.set(touches.map(touch => touch.decoration.range(touch.from, touch.to)), true),
    atomic: Decoration.set(atomicTouches.map(range => atomicMark.range(range.from, range.to)), true),
    pending
  };
}

interface PreviewValue {
  decorations: DecorationSet;
  atomic: DecorationSet;
  pending: TableWidget | null;
  draftFrom: number | null;
}

const scheduledFocus = new WeakSet<PreviewValue>();

function livePreview(runtime: Runtime) {
  const field = StateField.define<PreviewValue>({
    create: state => ({ ...buildDecorations(state, runtime), draftFrom: null }),
    update(value, transaction) {
      const forced = transaction.effects.some(effect => effect.is(refreshEffect));
      if (!transaction.docChanged && !transaction.selection && !forced) return value;
      if (transaction.annotation(tablePark) === true) return { ...buildDecorations(transaction.state, runtime), draftFrom: null };
      const synced = transaction.annotation(tableSync) === true;
      const inserted = transaction.annotation(tableFocus) === true;
      const oldDoc = transaction.startState.doc;
      const oldHead = transaction.startState.selection.main.head;
      const oldLine = oldDoc.lineAt(oldHead);
      // 刚在源码里敲完表头/分隔行并回车：表格转成部件并把新行加出来；表格已经存在时在表后回车不触发。
      // 必须确认是在分隔行末尾插入了一个换行（原行内容不变、下一行是新的空行且光标在那里），
      // 不能只看「原行是分隔行」——继续敲分隔行字符时原行同样满足这个前提。
      const autoRow = transaction.docChanged && !synced && oldLine.number > 1
        && isSeparatorRow(oldLine.text) && /^\s*\|/.test(oldDoc.line(oldLine.number - 1).text)
        && transaction.state.doc.sliceString(oldLine.from, oldLine.to) === oldLine.text
        && oldLine.to + 1 <= transaction.state.doc.length
        && transaction.state.doc.lineAt(oldLine.to + 1).text === ''
        && transaction.state.doc.lineAt(oldLine.to + 1).from === oldLine.to + 1
        && transaction.state.selection.main.head === oldLine.to + 1;
      const next = transaction.state;
      let draftFrom = value.draftFrom === null ? null : transaction.changes.mapPos(value.draftFrom, -1);
      if (draftFrom !== null) {
        const line = draftFrom <= next.doc.length ? next.doc.lineAt(draftFrom) : null;
        const block = line && line.from === draftFrom ? validTableBlockAt(next, line.number) : null;
        const cursorLine = next.doc.lineAt(next.selection.main.head).number;
        const inside = !!block && next.selection.main.empty && cursorLine >= block.start && cursorLine <= block.end;
        if (!inside || autoRow || inserted || synced) draftFrom = null;
      }
      if (draftFrom === null && !autoRow && !inserted && !synced && transaction.docChanged
        && transaction.isUserEvent('input') && next.selection.main.empty) {
        const cursorLine = next.doc.lineAt(next.selection.main.head).number;
        const block = validTableBlockAt(next, cursorLine);
        if (block && cursorLine === block.start + 1) {
          const oldBlock = validTableBlockAt(transaction.startState, oldLine.number);
          if (!oldBlock) draftFrom = next.doc.line(block.start).from;
        }
      }
      const sourceFrom = draftFrom === null ? undefined : next.doc.lineAt(draftFrom).from;
      // ????????????????????????????????????????
      const cursorLine = next.doc.lineAt(next.selection.main.head).number;
      const cursorInTable = !!tableBlockAt(next, cursorLine);
      const movedInside = !transaction.docChanged && !!transaction.selection && next.selection.main.empty;
      return {
        ...buildDecorations(next, runtime, {
          focusCell: inserted || autoRow || movedInside || (!synced && cursorInTable && next.selection.main.empty),
          autoRow,
          sourceFrom
        }),
        draftFrom
      };
    },
    provide: current => [
      EditorView.decorations.from(current, value => value.decorations),
      EditorView.atomicRanges.of(view => view.state.field(current).atomic),
      EditorView.updateListener.of(update => {
        const value = update.view.state.field(current);
        const widget = value.pending;
        if (!widget || scheduledFocus.has(value)) return;
        scheduledFocus.add(value);
        queueMicrotask(() => {
          if (update.view.dom.isConnected && widget.focusHint) widget.applyFocusHint(update.view);
        });
      })
    ]
  });
  return field;
}

function continueList(view: EditorView): boolean {
  const state = view.state;
  const main = state.selection.main;
  if (!main.empty) return false;
  const line = state.doc.lineAt(main.from);
  const offset = main.from - line.from;
  // 引用 / 标注：回车继续 `> `，空引用行回车退出引用。
  const quote = /^([ \t]*>)( ?)(.*)$/.exec(line.text);
  if (quote) {
    const prefix = `${quote[1]} `;
    const contentStart = quote[1].length + quote[2].length;
    const content = quote[3];
    if (offset < contentStart) return false;
    if (offset < line.text.length) {
      const rest = content.slice(offset - contentStart);
      const insert = '\n' + prefix + rest;
      view.dispatch({
        changes: { from: main.from, to: line.to, insert },
        selection: { anchor: main.from + 1 + prefix.length },
        scrollIntoView: true
      });
      return true;
    }
    if (content.trim() === '') {
      view.dispatch({ changes: { from: line.from, to: line.to, insert: '' }, selection: { anchor: line.from }, scrollIntoView: true });
      return true;
    }
    const insert = '\n' + prefix;
    view.dispatch({ changes: { from: line.to, to: line.to, insert }, selection: { anchor: line.to + insert.length }, scrollIntoView: true });
    return true;
  }
  const parsed = parseTaskLine(line.text);
  if (!parsed?.hasListMarker) return false;
  const startOffset = parsed.titleFrom;
  const endOffset = parsed.titleTo;
  // 行尾 ` ^t=` 是隐藏锚点：标题的末尾在锚点之前，回车/续行都按标题末尾算。
  if (offset < startOffset || offset > endOffset) return false;
  const marker = nextTaskLinePrefix(parsed);
  if (!marker) return false;
  const content = parsed.title;
  if (offset === endOffset) {
    const plan = scanPlanBlocks(state.doc).find(block => block.inner.some(item => item.number === line.number));
    if (content.trim() === '' && !parsed.anchor) {
      if (plan) {
        const doc = state.doc;
        if (line.to < doc.length) view.dispatch({ changes: { from: line.from, to: line.to + 1, insert: '' } });
        else view.dispatch({ changes: { from: Math.max(0, line.from - 1), to: line.to, insert: '' } });
        parkCursorAfterPlan(view, plan.groupId);
        return true;
      }
      view.dispatch({ changes: { from: line.from, to: line.from + parsed.prefixEnd, insert: '' }, selection: { anchor: line.from + parsed.indent.length }, scrollIntoView: true });
      return true;
    }
    const insert = '\n' + marker;
    view.dispatch({ changes: { from: line.to, to: line.to, insert }, selection: { anchor: line.to + insert.length }, scrollIntoView: true });
    return true;
  }
  // 标题中间回车：拆成两条。原行保留锚点（原事项改标题），新行带续行标记。
  const suffixText = line.text.slice(parsed.titleTo);
  const rest = content.slice(offset - startOffset);
  const insert = suffixText + '\n' + marker + rest;
  view.dispatch({
    changes: { from: main.from, to: line.to, insert },
    selection: { anchor: main.from + suffixText.length + 1 + marker.length },
    scrollIntoView: true
  });
  return true;
}

function inlineTypeForMarkers(before: string, after: string): InlineMarkType | null {
  if (before !== after) return null;
  if (before === '**') return 'bold';
  if (before === '*') return 'italic';
  if (before === '~~') return 'strike';
  if (before === '==') return 'highlight';
  if (before === '`') return 'code';
  return null;
}

/** 没有选区时在光标处插入一对标记，光标停在中间；只在光标不落进已有语法结构时执行。 */
function insertEmptyInlineFormat(view: EditorView, type: InlineMarkType): boolean {
  const selection = view.state.selection.main;
  const line = view.state.doc.lineAt(selection.from);
  const prefix = parseLinePrefix(line.text);
  const offset = selection.from - line.from;
  if (offset < prefix.contentStart) return false;
  if (line.text.trimStart().startsWith('|')) return false;
  const content = line.text.slice(prefix.contentStart);
  const local = offset - prefix.contentStart;
  const inserted = insertEmptyInlineMark(content, local, type);
  if (!inserted) return false;
  const insertedLength = inserted.source.length - content.length;
  view.dispatch({
    changes: { from: selection.from, insert: inserted.source.slice(local, local + insertedLength) },
    selection: { anchor: selection.from + insertedLength / 2 },
    userEvent: 'input.format',
    scrollIntoView: true,
  });
  view.focus();
  return true;
}

/** 语义化的行内格式命令：解析选区内的行内内容、切换样式、再重新输出并验证。 */
function applyInlineFormat(view: EditorView, type: InlineMarkType): boolean {
  const selection = view.state.selection.main;
  if (selectionTouchesStructuredBlock(view.state.doc, selection.from, selection.to)) return false;
  if (selection.empty) return insertEmptyInlineFormat(view, type);
  const plan = planInlineFormat(view.state, type);
  if (!plan) return false;
  view.dispatch({
    changes: plan.changes,
    selection: { anchor: plan.selection.anchor, head: plan.selection.head },
    userEvent: 'input.format',
    scrollIntoView: true,
  });
  view.focus();
  return true;
}

/** 在引用/callout 中粘贴多行纯文本时，给后续行补上同一引用前缀。 */
function quotePrefixOf(text: string): string {
  return /^([ \t]*(?:>[ \t]?)+)/.exec(text)?.[1] ?? '';
}

function quoteAwarePaste(view: EditorView, text: string): boolean {
  const selection = view.state.selection.main;
  const startLine = view.state.doc.lineAt(selection.from);
  const endLine = view.state.doc.lineAt(selection.to);
  if (startLine.number !== endLine.number) return false;
  if (inCodeBlockAt(view.state.doc, selection.from) || planBlockAt(view.state.doc, selection.from)) return false;
  // callout 标题行属于标注语法本身，不应被当作文本继续加引用前缀。
  if (/^([ \t]*>)[ \t]?\[![^\]]+\]/.test(startLine.text)) return false;
  const prefix = quotePrefixOf(startLine.text);
  if (!prefix || selection.from < startLine.from + prefix.length) return false;
  const lines = text.split('\n');
  for (let index = 1; index < lines.length; index++) {
    if (!/^[ \t]*>/.test(lines[index])) lines[index] = prefix + lines[index];
  }
  const insert = lines.join('\n');
  view.dispatch({
    changes: { from: selection.from, to: selection.to, insert },
    selection: { anchor: selection.from + insert.length },
    userEvent: 'input.paste',
    scrollIntoView: true,
  });
  return true;
}

function replaceSelectedLinesIn(view: EditorView, transform: (text: string, lineNumber: number, ordinal: number) => string | null, countOrdinals = false): boolean {
  const { state } = view;
  const main = state.selection.main;
  if (selectionTouchesStructuredBlock(state.doc, main.from, main.to)) return false;
  const first = state.doc.lineAt(main.from).number;
  const last = state.doc.lineAt(main.to).number;
  const allowEmpty = first === last;
  const changes: { from: number; to: number; insert: string }[] = [];
  let ordinal = 1;
  for (let n = first; n <= last; n++) {
    const line = state.doc.line(n);
    if (!line.text.trim() && !allowEmpty) continue;
    const next = transform(line.text, n, ordinal);
    if (next === null || next === line.text) continue;
    const change = linePrefixChange(line.text, next);
    if (!change) continue;
    changes.push({ from: line.from + change.from, to: line.from + change.to, insert: change.insert });
    if (countOrdinals) ordinal++;
  }
  if (!changes.length) return false;
  if (main.empty) {
    const mapped = state.changes(changes).mapPos(main.head, 1);
    view.dispatch({ changes, selection: EditorSelection.cursor(mapped) });
  } else {
    view.dispatch({ changes });
  }
  view.focus();
  return true;
}

function toggleQuoteIn(view: EditorView): boolean {
  const { state } = view;
  const main = state.selection.main;
  if (selectionTouchesStructuredBlock(state.doc, main.from, main.to)) return false;
  const first = state.doc.lineAt(main.from).number;
  const last = state.doc.lineAt(main.to).number;
  const lines: string[] = [];
  const single = first === last;
  for (let n = first; n <= last; n++) {
    const text = state.doc.line(n).text;
    if (text.trim() || single) lines.push(text);
  }
  if (!lines.length) return false;
  const remove = lines.every(text => parseLinePrefix(text).quoted);
  return replaceSelectedLinesIn(view, text => remove ? removeQuotePrefix(text) : addQuotePrefix(text));
}

function toggleLinePrefixIn(view: EditorView, prefix: string) {
  if (prefix === '> ') { toggleQuoteIn(view); return; }
  const heading = /^(#{1,6})\s+$/.exec(prefix);
  if (heading) {
    replaceSelectedLinesIn(view, text => toggleHeadingPrefix(text, heading[1].length));
    return;
  }
  let kind: ListKind | null = null;
  if (prefix.startsWith('- [')) kind = 'task';
  else if (/^\d/.test(prefix)) kind = 'ordered';
  else if (prefix === '- ' || prefix === '* ' || prefix === '+ ') kind = 'bullet';
  if (!kind) return;
  const ordered = kind === 'ordered';
  replaceSelectedLinesIn(view, (text, _lineNumber, ordinal) => {
    if (!ordered) return toggleListPrefix(text, kind!);
    return toggleListPrefix(text, kind, ordinal);
  }, ordered);
}

function clearLineFormatIn(view: EditorView) {
  replaceSelectedLinesIn(view, text => clearBlockPrefix(text));
}

function toggleCodeBlockIn(view: EditorView) {
  const { state } = view;
  const main = state.selection.main;
  if (selectionTouchesStructuredBlock(state.doc, main.from, main.to)) return;
  const first = state.doc.lineAt(main.from);
  const last = state.doc.lineAt(main.to);
  if (/^```/.test(first.text) && last.number > first.number && /^```\s*$/.test(last.text)) {
    const openTo = first.to + 1 <= state.doc.length ? first.to + 1 : first.to;
    const closeFrom = last.from - 1 >= 0 ? last.from - 1 : last.from;
    view.dispatch({ changes: [{ from: closeFrom, to: last.to, insert: '' }, { from: first.from, to: openTo, insert: '' }] });
  } else {
    const selected = state.sliceDoc(first.from, last.to);
    view.dispatch({
      changes: [{ from: first.from, insert: '```\n' }, { from: last.to, insert: '\n```' }],
      selection: { anchor: first.from + 4, head: first.from + 4 + selected.length }
    });
  }
  view.focus();
}

interface TaskSuffix { limit: number; end: number }

/** 行尾隐藏的 ` ^t=<taskId>` 的数据锚点范围；limit 是标题最后一个字符之后的位置。 */
function taskSuffixAt(doc: EditorView['state']['doc'], pos: number): TaskSuffix | null {
  if (pos < 0 || pos > doc.length) return null;
  const line = doc.lineAt(pos);
  const parsed = parseTaskLine(line.text);
  if (!parsed?.anchor) return null;
  return { limit: line.from + parsed.titleTo, end: line.to };
}

function taskAnchorState(doc: EditorView['state']['doc']) {
  const valid = new Set<string>();
  for (let n = 1; n <= doc.lines; n++) {
    const text = doc.line(n).text;
    if (!text.includes('^t=')) continue;
    const parsed = parseTaskLine(text);
    // 空标题时，复选框与锚点之间还需要额外保留一个空白，否则在标题起点输入会直接吞掉锚点前的空格。
    if (parsed?.anchor && parsed.hasListMarker && parsed.hasCheckbox && parsed.titleGap.length > 0) valid.add(parsed.anchor.taskId);
  }
  return valid;
}

/** 只有可能动到锚点/任务前缀的事务才需要全篇扫描，纯标题输入不走昂贵的校验。 */
function mayAffectTaskAnchor(oldDoc: EditorView['state']['doc'], transaction: Transaction) {
  let affected = false;
  transaction.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
    if (affected) return false;
    const removed = oldDoc.sliceString(fromA, toA);
    if (removed.includes('\n') || inserted.toString().includes('\n')) { affected = true; return false; }
    const first = oldDoc.lineAt(Math.min(fromA, oldDoc.length)).number;
    const last = oldDoc.lineAt(Math.min(toA, oldDoc.length)).number;
    for (let n = first; n <= last; n++) {
      const line = oldDoc.line(n);
      const parsed = parseTaskLine(line.text);
      if (!parsed?.anchor) continue;
      const titleFrom = line.from + parsed.titleFrom;
      const titleTo = line.from + parsed.titleTo;
      if (parsed.title !== '' && fromA >= titleFrom && toA <= titleTo) continue;
      affected = true;
      return false;
    }
  });
  return affected;
}

const taskSuffixGuard = EditorState.transactionFilter.of(transaction => {
  const oldDoc = transaction.startState.doc;
  let blocked = false;
  if (transaction.docChanged) {
    // 1. 不允许局部改坏隐藏的 `^t=` 后缀。
    transaction.changes.iterChanges((fromA, toA) => {
      if (blocked) return;
      const first = oldDoc.lineAt(Math.min(fromA, oldDoc.length)).number;
      const last = oldDoc.lineAt(Math.min(toA, oldDoc.length)).number;
      for (let n = first; n <= last; n++) {
        const line = oldDoc.line(n);
        const parsed = parseTaskLine(line.text);
        if (!parsed?.anchor) continue;
        const limit = line.from + parsed.titleTo;
        const overlapsSuffix = fromA < line.to && toA > limit;
        const coversWholeSuffix = fromA <= limit && toA >= line.to;
        if (overlapsSuffix && !coversWholeSuffix) { blocked = true; return; }
      }
    });
    // 2. 删除复选框/列表符号/行合并等结构编辑不能让已有锚点变成藏在标题里的裸文本。
    if (!blocked && mayAffectTaskAnchor(oldDoc, transaction)) {
      const before = taskAnchorState(oldDoc);
      if (before.size) {
        const after = taskAnchorState(transaction.newDoc);
        const newText = transaction.newDoc.toString();
        for (const id of before) {
          // 用子串而非带边界的正则：行合并后旧锚点可能紧跟 `-`、标题文字等，不能因此漏判。
          if (!after.has(id) && newText.includes(`^t=${id}`)) { blocked = true; break; }
        }
      }
    }
  }
  if (blocked) return [];
  if (!transaction.selection) return transaction;
  const newDoc = transaction.newDoc;
  let changed = false;
  const clamp = (pos: number) => {
    const suffix = taskSuffixAt(newDoc, pos);
    if (!suffix) return pos;
    return pos > suffix.limit && pos <= suffix.end ? suffix.limit : pos;
  };
  const ranges = transaction.newSelection.ranges.map(range => {
    const anchor = clamp(range.anchor);
    const head = clamp(range.head);
    if (anchor === range.anchor && head === range.head) return range;
    changed = true;
    return EditorSelection.range(anchor, head);
  });
  if (!changed) return transaction;
  return [transaction, { selection: EditorSelection.create(ranges, transaction.newSelection.mainIndex) }];
});

const theme = EditorView.theme({
  '&': { fontSize: '16px', color: 'var(--theme-ink, #343434)' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'inherit', lineHeight: '1.85', overflow: 'visible' },
  '.cm-content': { padding: '0', caretColor: 'var(--theme-ink, #343434)' },
  '.cm-line': { padding: '0' },
  '.cm-md-mark': { color: 'var(--theme-faint, #b8b8b8)', fontWeight: '400', fontStyle: 'normal', textDecoration: 'none', background: 'none' },
  '.cm-md-strong': { fontWeight: '700' },
  '.cm-md-em': { fontStyle: 'italic' },
  '.cm-md-strike': { textDecoration: 'line-through' },
  '.cm-md-highlight': { background: 'var(--theme-highlight, #fff3a3)', borderRadius: '2px', padding: '0 1px' },
  '.cm-md-code-inline': { fontFamily: 'Consolas, monospace', fontSize: '14px', background: 'var(--theme-hover, #f5f5f5)', borderRadius: '3px', padding: '1px 4px' },
  '.cm-md-link': { color: 'var(--theme-link, #3b6ea5)', textDecoration: 'underline', textUnderlineOffset: '3px', cursor: 'pointer' },
  '.cm-md-h1': { fontSize: '30px', fontWeight: '700', lineHeight: '1.5' },
  '.cm-md-h2': { fontSize: '24px', fontWeight: '700', lineHeight: '1.5' },
  '.cm-md-h3': { fontSize: '20px', fontWeight: '600', lineHeight: '1.55' },
  '.cm-md-h4': { fontSize: '17px', fontWeight: '600' },
  '.cm-md-h5': { fontSize: '16px', fontWeight: '600' },
  '.cm-md-h6': { fontSize: '15px', fontWeight: '600', color: 'var(--theme-muted, #7c7c7c)' },
  '.cm-md-quote': { borderLeft: '3px solid var(--theme-muted, #a6a6a6)', paddingLeft: '18px', color: 'var(--theme-muted, #6d6d6d)' },
  '.cm-md-code-line': { fontFamily: 'Consolas, monospace', fontSize: '14px', background: 'var(--theme-hover, #f5f5f5)' },
  '.cm-md-code-fence': { color: 'var(--theme-faint, #b8b8b8)' },
  '.cm-md-table-edit': { fontFamily: 'Consolas, monospace', fontSize: '14px' },
  '.cm-md-fence-hidden': { height: '0', lineHeight: '0', overflow: 'hidden', padding: '0', margin: '0', fontSize: '0' },
  '.cm-md-fence': { fontSize: '12px', color: 'var(--theme-faint, #b8b8b8)' },
  '.cm-md-list-mark': { color: 'var(--theme-faint, #b8b8b8)' }
});

export function TextEditor({ documentId, initial, onChange, onSave, taskRevision, callbacks, onReady }: {
  documentId: string;
  initial: string;
  onChange: (value: string) => void;
  onSave?: () => void;
  taskRevision?: number;
  callbacks?: TextEditorCallbacks;
  onReady?: (api: TextEditorApi | null) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const runtime = useRef<Runtime | null>(null);
  const change = useRef(onChange);
  const save = useRef(onSave);
  const ready = useRef(onReady);
  const initialText = useRef(initial);
  const callbackRef = useRef<TextEditorCallbacks>(callbacks ?? {});
  change.current = onChange;
  save.current = onSave;
  ready.current = onReady;
  callbackRef.current = callbacks ?? {};
  if (!runtime.current) runtime.current = { getCallbacks: () => callbackRef.current, view: null, extensions: [], silent: false, activeTable: null, activeCell: null };

  useEffect(() => {
    const current = runtime.current!;
    if (!host.current) return;
    const extensions: Extension[] = [
      history(),
      drawSelection(),
      taskSuffixGuard,
      EditorView.lineWrapping,
      markdown({ base: markdownLanguage, extensions: [HighlightSyntax], addKeymap: false }),
      livePreview(current),
      theme,
      keymap.of([
        { key: 'Enter', run: continueList },
        { key: 'Backspace', run: view => deleteEmptyPlanTask(view, current) },
        { key: 'Delete', run: view => deleteTaskTitleAtPrefix(view) || deleteEmptyPlanTask(view, current) },
        { key: 'Mod-b', run: view => applyInlineFormat(view, 'bold') },
        { key: 'Mod-i', run: view => applyInlineFormat(view, 'italic') },
        { key: 'Mod-Shift-h', run: view => applyInlineFormat(view, 'highlight') },
        { key: 'Mod-s', preventDefault: true, run: () => { save.current?.(); return true; } },
        ...defaultKeymap, ...historyKeymap, indentWithTab
      ]),
      EditorView.updateListener.of(update => { if (update.docChanged && !current.silent) change.current(update.state.doc.toString()); }),
      EditorView.domEventHandlers({
        mousedown(event, view) {
          if (event.button !== 0 || event.shiftKey || event.altKey || event.metaKey || event.ctrlKey) return false;
          const target = event.target instanceof Element ? event.target.closest<HTMLElement>('.cm-line') : null;
          if (!target) return false;
          try {
            const pos = view.posAtDOM(target, 0);
            if (typeof pos === 'number') {
              const line = view.state.doc.lineAt(pos);
              const parsed = parseTaskLine(line.text);
              if (parsed?.hasCheckbox) {
                const box = target.querySelector<HTMLElement>('.cm-md-checkbox-wrap');
                const input = box?.querySelector<HTMLInputElement>('.cm-md-checkbox') ?? null;
                if (event.target === input) return false;
                if (box && event.target instanceof Node && box.contains(event.target)) {
                  // 点击复选框外圈的留白时，原生控件不会切换；交给默认点击会把光标放到整行行首。
                  event.preventDefault();
                  view.dispatch({ selection: { anchor: line.from + parsed.titleFrom } });
                  view.focus();
                  return true;
                }
                const rect = box?.getBoundingClientRect();
                // 点在复选框左侧/空白行左侧时，把光标落到标题起点。否则后续 Delete 会从结构前缀开始，
                // 把一整行待办（或计划事项）与上一行合并。
                if (rect && (event.clientX <= rect.right || parsed.title === '')) {
                  event.preventDefault();
                  view.dispatch({ selection: { anchor: line.from + parsed.titleFrom } });
                  view.focus();
                  return true;
                }
              }
            }
            if ((target.textContent ?? '').trim() !== '') return false;
            // 空白行（尤其是表格部件前后的空白行）用坐标反查会落到相邻表格并被自动挪到表尾；
            // 空行本身没有内容，直接用 DOM 行节点定位。注意空标题任务行也没有可见文本，
            // 它的源码却非空，不能按空行抢走鼠标定位。
            if (typeof pos !== 'number' || view.state.doc.lineAt(pos).text !== '') return false;
            event.preventDefault();
            view.dispatch({ selection: { anchor: pos } });
            view.focus();
            return true;
          } catch { return false; }
        },
        click(event, view) {
          if (!(event.metaKey || event.ctrlKey)) return false;
          const target = event.target;
          if (!(target instanceof Element)) return false;
          const link = target.closest('.cm-md-link');
          if (!link) return false;
          const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
          if (pos === null) return false;
          let found: string | null = null;
          let node = syntaxTree(view.state).resolveInner(pos, 1);
          while (node && node.name !== 'Link') node = node.parent as typeof node;
          if (node) {
            const raw = view.state.doc.sliceString(node.from, node.to);
            const match = /\]\(([^)\s]+)\)/.exec(raw);
            if (match) found = match[1];
          }
          const href = found ?? link.getAttribute('data-href');
          if (!href) return false;
          event.preventDefault();
          current.getCallbacks().openLink?.(href);
          return true;
        },
        paste(event, view) {
          const files = Array.from(event.clipboardData?.files ?? []).filter(file => file.type.startsWith('image/'));
          if (files.length) {
            event.preventDefault();
            void insertImagesInto(view, files, view.state.selection.main.from, current);
            return true;
          }
          const text = event.clipboardData?.getData('text/plain') ?? '';
          if (text.includes('\n') || text.includes('\r')) {
            const normalized = text.replace(/\r\n?/g, '\n');
            if (quoteAwarePaste(view, normalized)) { event.preventDefault(); return true; }
          }
          return false;
        },
        drop(event, view) {
          const files = Array.from(event.dataTransfer?.files ?? []).filter(file => file.type.startsWith('image/'));
          if (!files.length) return false;
          event.preventDefault();
          const pos = view.posAtCoords({ x: event.clientX, y: event.clientY }) ?? view.state.selection.main.from;
          void insertImagesInto(view, files, pos, current);
          return true;
        }
      }),
      EditorView.contentAttributes.of({ 'aria-label': '文档正文', 'data-text-editor': documentId })
    ];
    current.extensions = extensions;
    const docText = initialText.current;
    const instance = new EditorView({ state: EditorState.create({ doc: docText, extensions, selection: EditorSelection.cursor(docText.length) }), parent: host.current });
    current.view = instance;
    const unregisterSearch = registerSearchView(instance);
    const getView = () => runtime.current!.view!;
    const getActiveCell = () => {
      const table = current.activeTable;
      const cell = current.activeCell;
      return table && cell && table.isActiveCell(cell) ? { table, cell } : null;
    };
    const api: TextEditorApi = {
      focus: where => {
        const view = getView();
        if (where === 'start') view.dispatch({ selection: { anchor: 0 } });
        else if (where === 'end') view.dispatch({ selection: { anchor: view.state.doc.length } });
        view.focus();
      },
      getText: () => getView().state.doc.toString(),
      setText: text => {
        const view = getView();
        current.silent = true;
        try {
          view.setState(EditorState.create({ doc: text, extensions: current.extensions }));
        } finally { current.silent = false; }
      },
      insertSnippet: (snippet, caretOffset) => {
        if (getActiveCell()) return;
        const view = getView();
        const doc = view.state.doc;
        const main = view.state.selection.main;
        if (selectionTouchesStructuredBlock(doc, main.from, main.to)) return;
        const line = doc.lineAt(main.from);
        // 块级语法不能直接插进引用、列表项或标题里，否则裸片段会把原有块截断。
        // 这些位置应该由对应块的命令处理，而不是把新块从中间的块里撕出来。
        if (/^[ \t]*(?:>|(?:[-*+]|\d{1,9}[.)])[ \t]+|#{1,6}[ \t]+)/.test(line.text)) return;
        const offset = caretOffset ?? snippet.length;
        const from = main.from;
        const to = main.to;
        const before = doc.sliceString(0, from);
        const after = doc.sliceString(to);
        const startsAtLineStart = from === 0 || before.endsWith('\n');
        const endsAtLineEnd = to === doc.length || after.startsWith('\n');
        let prefix = '';
        let suffix = '';
        if (startsAtLineStart) {
          if (from > 0) {
            const previous = doc.lineAt(from - 1);
            if (previous.text.trim() !== '') prefix = '\n';
          }
        } else {
          // 在行中间插入块：先把原行拆开，再给块留出独立的前后空行。
          prefix = '\n\n';
        }
        if (endsAtLineEnd) {
          if (to < doc.length) {
            const next = doc.lineAt(to + 1);
            if (next.text.trim() !== '') suffix = '\n';
          }
        } else {
          suffix = '\n\n';
        }
        const insert = prefix + snippet + suffix;
        view.dispatch({
          changes: { from, to, insert },
          selection: { anchor: from + prefix.length + offset },
          scrollIntoView: true,
          userEvent: 'input',
          annotations: tableFocus.of(true),
        });
        view.focus();
      },
      insertImages: async (files, position) => {
        const view = getView();
        await insertImagesInto(view, files, position ?? view.state.selection.main.from, current);
      },
      wrapSelection: (before, after) => {
        const view = getView();
        const active = getActiveCell();
        if (active) active.table.wrapCellSelection(active.cell, before, after, view);
        else {
          const type = inlineTypeForMarkers(before, after);
          if (type) applyInlineFormat(view, type);
        }
      },
      toggleLinePrefix: prefix => { if (!getActiveCell()) toggleLinePrefixIn(getView(), prefix); },
      clearLineFormat: () => { if (!getActiveCell()) clearLineFormatIn(getView()); },
      toggleCodeBlock: () => { if (!getActiveCell()) toggleCodeBlockIn(getView()); },
      toggleQuote: () => { if (!getActiveCell()) toggleLinePrefixIn(getView(), '> '); },
      undo: () => {
        const view = getView();
        const active = getActiveCell();
        if (active) {
          active.table.commitCell(active.cell, view);
          const { row, col } = active.table.cellPos(active.cell);
          undo(view);
          restoreTableCellFocus(view, active.table.from, row, col);
        } else undo(view);
      },
      redo: () => {
        const view = getView();
        const active = getActiveCell();
        if (active) {
          active.table.commitCell(active.cell, view);
          const { row, col } = active.table.cellPos(active.cell);
          redo(view);
          restoreTableCellFocus(view, active.table.from, row, col);
        } else redo(view);
      },
      selectAll: () => {
        const view = getView();
        const active = getActiveCell();
        if (active) {
          active.table.selectCellContents(active.cell);
          active.cell.focus({ preventScroll: true });
          return;
        }
        view.dispatch({ selection: { anchor: 0, head: view.state.doc.length } });
        view.focus();
      },
      getContext: () => {
        const view = getView();
        const active = getActiveCell();
        if (active) {
          return {
            taskId: null,
            inPlan: false,
            groupId: null,
            isHabit: false,
            planPresentation: 'todo',
            planTaskCount: 0,
            lineText: active.cell.textContent ?? '',
            hasSelection: active.table.cellHasSelection(active.cell),
            surface: 'table-cell',
            inCodeBlock: false,
            inCalloutHeader: false,
            insertBlocked: false
          };
        }
        const main = view.state.selection.main;
        const line = view.state.doc.lineAt(main.from);
        const parsed = parseTaskLine(line.text);
        const plan = planBlockAt(view.state.doc, main.from);
        const taskId = parsed?.hasCheckbox ? parsed.anchor?.taskId ?? null : null;
        return {
          taskId,
          inPlan: !!plan,
          groupId: plan?.groupId ?? null,
          isHabit: taskId ? !!current.getCallbacks().resolveTask?.(taskId)?.habitId : false,
          planPresentation: plan?.presentation === 'table' ? 'table' : 'todo',
          planTaskCount: plan ? plan.inner.filter(item => !!parseTaskLine(item.text)?.anchor).length : 0,
          lineText: line.text,
          hasSelection: !main.empty,
          surface: 'document',
          inCodeBlock: inCodeBlockAt(view.state.doc, main.from),
          inCalloutHeader: inCalloutHeaderAt(view.state.doc, main.from),
          insertBlocked: /^[ \t]*(?:>|(?:[-*+]|\d{1,9}[.)])[ \t]+|#{1,6}[ \t]+)/.test(line.text)
        };
      },
      tableAction: (from, action, row, col) => applyTableAction(getView(), from, action, row, col),
      anchorTasks: tasks => anchorTaskLines(getView(), tasks, current),
      getPlanTaskTitles: () => {
        const view = getView();
        const refs: { taskId: string; title: string }[] = [];
        for (const block of scanPlanBlocks(view.state.doc)) for (const line of block.inner) {
          const parsed = planTaskSourceLine(line.text);
          if (parsed) refs.push({ taskId: parsed.taskId, title: parsed.title });
        }
        return refs;
      },
      reconcilePlanTaskTitles: titles => {
        const view = getView();
        const changes: { from: number; to: number; insert: string }[] = [];
        for (const block of scanPlanBlocks(view.state.doc)) for (const item of block.inner) {
          const parsed = planTaskSourceLine(item.text);
          if (!parsed) continue;
          const title = titles.get(parsed.taskId);
          if (title === undefined) continue;
          if (title === parsed.title && parsed.hasCheckbox) continue;
          const next = replacePlanTaskTitle(parsed, title);
          if (next !== item.text) changes.push({ from: item.from, to: item.to, insert: next });
        }
        if (!changes.length) return;
        current.silent = true;
        try {
          view.dispatch({ changes, annotations: Transaction.addToHistory.of(false) });
        } finally { current.silent = false; }
      },
      hasPendingPlanDraft: () => scanPlanBlocks(getView().state.doc).some(block => block.inner.some(line => {
        const info = planTaskLineInfo(line.text);
        // 空的新事项行只是输入占位，不是待保存内容；否则自动保存后永远不会清掉草稿。
        return info.title !== '' && !info.taskId;
      })),
      isComposing: () => {
        const view = getView();
        return !!view.composing || !!current.activeTable?.state.composing;
      },
      newTaskAfter: taskId => newTaskAfterIn(getView(), taskId),
      togglePlanPresentation: groupId => {
        const view = getView();
        const block = planBlockById(view.state.doc, groupId);
        if (!block) return;
        const next = block.presentation === 'table' ? 'todo' : 'table';
        rewritePlanAttrs(view, groupId, { presentation: next });
        if (next === 'table') parkCursorAfterPlan(view, groupId);
        view.focus();
      },
      convertPlanToChecklist: groupId => convertPlanToChecklistIn(getView(), groupId, current),
      deletePlanGroup: groupId => deletePlanBlockIn(getView(), groupId),
      addPlanTask: groupId => addPlanTaskLine(getView(), groupId),
      convertSelectionToPlan: () => { if (!getActiveCell()) convertSelectionToPlanIn(getView()); },
      replaceTaskIdentity: taskId => replaceTaskIdentityIn(getView(), taskId),
      setCursorAtPoint: (x, y, target) => {
        const view = getView();
        let pos = view.posAtCoords({ x, y });
        // 表格块部件旁的空白行是块布局的例外：坐标反查会落到下一张表的开头，
        // 再被表格逻辑挪到表尾。右键在空白行时以 DOM 行节点为准，保证插入位置就是空行。
        const targetElement = target instanceof Element ? target : target instanceof Node ? target.parentElement : null;
        const lineElement = targetElement?.closest<HTMLElement>('.cm-line');
        if (lineElement && !(lineElement.textContent ?? '').trim()) {
          try {
            const domPos = view.posAtDOM(lineElement, 0);
            if (typeof domPos === 'number' && view.state.doc.lineAt(domPos).text === '') pos = domPos;
          } catch { /* 使用坐标反查 */ }
        } else if (pos === null && target instanceof Node) {
          try { pos = view.posAtDOM(target, 0); } catch { pos = null; }
        }
        if (pos === null) return;
        const main = view.state.selection.main;
        if (pos < main.from || pos > main.to) view.dispatch({ selection: { anchor: pos } });
      },
      deleteCurrentLine: () => {
        if (getActiveCell()) return;
        const view = getView();
        const main = view.state.selection.main;
        const line = view.state.doc.lineAt(main.from);
        const plan = planBlockAt(view.state.doc, main.from);
        if (plan && (plan.openLine === line.number || plan.closeLine === line.number)) { deletePlanBlockIn(view, plan.groupId); return; }
        if (plan) {
          const taskId = parseTaskLine(line.text)?.anchor?.taskId;
          if (taskId) current.getCallbacks().markTaskDeleted?.(taskId);
        }
        deleteDocumentLine(view, line.number, plan?.openLine);
      }
    };
    ready.current?.(api);
    instance.focus();
    return () => { unregisterSearch(); ready.current?.(null); instance.destroy(); current.view = null; };
  }, [documentId]);

  useEffect(() => {
    if (taskRevision === undefined) return;
    runtime.current?.view?.dispatch({ effects: refreshEffect.of(null) });
  }, [taskRevision]);

  return <div className="text-editor-shell prose-editor" ref={host} />;
}

function applyTableAction(view: EditorView, from: number, action: TableAction, row: number, col: number) {
  const doc = view.state.doc;
  if (from > doc.length) return;
  const start = doc.lineAt(from);
  if (!/^\s*\|/.test(start.text)) return;
  let endLine = start.number;
  while (endLine + 1 <= doc.lines && /^\s*\|/.test(doc.line(endLine + 1).text)) endLine++;
  if (endLine < start.number + 1) return;
  const rawLines = Array.from({ length: endLine - start.number + 1 }, (_, index) => doc.line(start.number + index).text);
  const { rows, aligns } = parseTableLines(rawLines);
  const cols = Math.max(1, aligns.length, rows[0]?.length ?? 0);
  const r = Math.min(Math.max(row, 0), rows.length - 1);
  const c = Math.min(Math.max(col, 0), cols - 1);
  const emptyRow = () => Array.from({ length: cols }, () => '');
  const to = doc.line(endLine).to;
  let text: string | null = null;
  switch (action) {
    case 'row-above': rows.splice(r, 0, emptyRow()); break;
    case 'row-below': rows.splice(r + 1, 0, emptyRow()); break;
    case 'row-delete': rows.splice(r, 1); if (!rows.length) rows.push(emptyRow()); break;
    case 'col-left': rows.forEach(item => item.splice(c, 0, '')); aligns.splice(c, 0, null); break;
    case 'col-right': rows.forEach(item => item.splice(c + 1, 0, '')); aligns.splice(c + 1, 0, null); break;
    case 'col-delete': if (cols > 1) { rows.forEach(item => item.splice(c, 1)); aligns.splice(c, 1); } break;
    case 'align-left': aligns[c] = 'left'; break;
    case 'align-center': aligns[c] = 'center'; break;
    case 'align-right': aligns[c] = 'right'; break;
    case 'delete-table': text = ''; break;
  }
  if (text === null) text = serializeTable(rows, aligns);
  if (action === 'delete-table') {
    view.dispatch({ changes: { from: start.from, to, insert: '' }, selection: { anchor: start.from }, annotations: tableSync.of(true) });
    view.focus();
    return;
  }
  const nextCols = Math.max(1, aligns.length, rows[0]?.length ?? 0);
  const focusRow = Math.min(Math.max(action === 'row-below' ? r + 1 : r, 0), rows.length - 1);
  const focusCol = Math.min(Math.max(action === 'col-right' ? c + 1 : c, 0), nextCols - 1);
  view.dispatch({ changes: { from: start.from, to, insert: text }, annotations: tableSync.of(true) });
  restoreTableCellFocus(view, start.from, focusRow, focusCol);
}

async function insertImagesInto(view: EditorView, files: File[], position: number, runtime: Runtime) {
  try {
    const images = await readImages(files);
    if (!view.dom.isConnected) return;
    const markdownText = images.map(image => `![${String(image.attrs.alt ?? '').replace(/[\[\]]/g, '')}](${String(image.attrs.src ?? '')})`).join('\n');
    const at = Math.min(position, view.state.doc.length);
    const prefix = at > 0 && view.state.doc.sliceString(at - 1, at) !== '\n' ? '\n' : '';
    const insert = prefix + markdownText + '\n';
    view.dispatch({ changes: { from: at, insert }, selection: { anchor: at + insert.length }, annotations: isolateHistory.of('full'), scrollIntoView: true });
    view.focus();
  } catch (error) {
    runtime.getCallbacks().onError?.((error as Error).message);
  }
}

/** 保存后把新建事项的 `^t=` 身份补回文本行，保证后续按键与重载都锚定同一个事项。 */
function anchorTaskLines(view: EditorView, tasks: { taskId: string; title: string }[], runtime: Runtime) {
  if (!tasks.length) return;
  const lines = scanPlanBlocks(view.state.doc).flatMap(block => block.inner);
  const anchored = new Set(lines.map(line => parseTaskLine(line.text)?.anchor?.taskId).filter((id): id is string => !!id));
  const byTitle = new Map<string, string[]>();
  // 逆序入栈，按文档顺序逐个消费同名草稿。已有锚点的改名事项不能再次分配。
  for (let i = tasks.length - 1; i >= 0; i--) {
    const { title, taskId } = tasks[i];
    if (anchored.has(taskId)) continue;
    const ids = byTitle.get(title) ?? [];
    ids.push(taskId);
    byTitle.set(title, ids);
  }
  const changes: { from: number; to: number; insert: string }[] = [];
  for (const line of lines) {
    const parsed = parseTaskLine(line.text);
    if (!parsed || parsed.hasAnchor) continue;
    const title = parsed.title.replaceAll('<br/>', '\n');
    const taskId = byTitle.get(title)?.pop();
    if (!taskId) continue;
    changes.push({ from: line.to, to: line.to, insert: ` ^t=${taskId}` });
  }
  if (!changes.length) return;
  runtime.silent = true;
  try {
    // CodeMirror 将 compose 续写合入上一次编辑，即使自动保存已超过分组时间。
    // 使用 addToHistory=false 会在撤销整段粘贴时留下孤立的 ^t= 锚点。
    view.dispatch({ changes, userEvent: 'input.type.compose' });
  } finally { runtime.silent = false; }
}
