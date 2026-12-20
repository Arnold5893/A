import type { EditorNode, Json } from '../contracts/index.js';
import { escapeInlineLiteral, serializeInlineMarkdown, type InlineStyleSpan } from './inline-markdown.js';

/**
 * 编辑器文本投影：EditorNode 树 ⇄ Markdown 源文本。
 *
 * 与 export-markdown.ts 的分工：导出给人看，允许有损；这里是文本编辑器的投影，
 * 必须无损往返（fromText(toText(doc)) 与 doc 结构等价）。所以它自带方言：
 * 计划框/分栏/嵌入写成 `::: 名称 属性` 包围块，事项引用用行尾 `^t=<taskId>`
 * 保留数据库身份。这些不追求外部工具可读——投影只活在内存里，存储仍是 JSON。
 *
 * 语法：一行即一个块，空行即空段落，块之间不需要空行。
 *   # 标题   > 引用   > [!图标] 标注   ``` 代码   --- 分割线
 *   - 无序   1. 有序   - [x] 待办（可带 ^t=id）
 *   ![替代文字](地址){width=320}
 *   | 表格 |           单元格内 <br> 分隔段落
 *   ::: plan groupId=…  /  ::: columns  /  ::: column width=6  /  ::: calendar …
 * 行内：`**粗**` `*斜*` `~~删~~` `` `码` `` `==高亮==` `[文字](地址)`，`<br/>` 为硬换行。
 * 表格单元格内的段落用 `<br>` 分隔（两套标记必须不同，否则单元格里的换行会变成新段落）。
 */

const INLINE_SPECIAL = /([\\`*_~=<[\]])/g;
// nodeId 只写入不读取（sameTodoBody 也把它排除），属于可再生的编辑期标识，不进投影。
const TRANSIENT = new Set(['draftTitle', 'draftVersion', 'convertedTaskIds', 'nodeId']);
const MARK_ORDER = ['link', 'bold', 'italic', 'strike', 'code', 'highlight'];
const WRAP: Record<string, string> = { bold: '**', italic: '*', strike: '~~', code: '`', highlight: '==' };
const ATOM_FENCES: Record<string, string> = { doc: 'childDocument', habit: 'habitDefinitionReference', calendar: 'calendarView', records: 'recordView', collection: 'documentCollection' };
/** 文档正文的权威 Markdown 源文本，保存在根节点 attrs 中随 content 一起持久化。 */
export const MARKDOWN_SOURCE_ATTR = 'markdownSource';

export function markdownSourceOf(node: EditorNode | null | undefined): string | null {
  const value = node?.attrs?.[MARKDOWN_SOURCE_ATTR];
  return typeof value === 'string' ? value : null;
}

export function withMarkdownSource<T extends EditorNode>(node: T, source: string): T {
  return { ...node, attrs: { ...(node.attrs ?? {}), [MARKDOWN_SOURCE_ATTR]: source } };
}

/** 服务端结构化修改后失效源文本缓存，让下次加载从派生树一次性重新投影。 */
export function withoutMarkdownSource<T extends EditorNode>(node: T): T {
  if (!node.attrs || !(MARKDOWN_SOURCE_ATTR in node.attrs)) return node;
  const attrs = { ...node.attrs };
  delete attrs[MARKDOWN_SOURCE_ATTR];
  return { ...node, attrs: Object.keys(attrs).length ? attrs : undefined };
}

export interface PlanTaskSourceLine {
  taskId: string;
  title: string;
  checked: boolean;
  /** 整行替换标题时的字符范围；包含标题后、锚点前的空白。 */
  titleStart: number;
  titleEnd: number;
  /** 同一行的来源文本，便于调用方做偏移编辑。 */
  text: string;
}

/**
 * 计划框内 `- [ ] 标题 ^t=<taskId>` 的行解析。任务标题在源文本里是任务数据库的可编辑缓存，
 * 真正的任务身份是 taskId；所有需要读取或重写标题的地方都走这里，避免几套正则各写一遍。
 */
export function planTaskSourceLine(text: string): PlanTaskSourceLine | null {
  const identity = /\s+\^t=([\w-]+)\s*$/.exec(text);
  if (!identity) return null;
  const before = text.slice(0, identity.index);
  const marker = /^\s*(?:[-*+]|\d{1,9}[.)])\s+(?:\[([ xX])\]\s+)?/.exec(before);
  const titleStart = marker?.[0].length ?? 0;
  const title = before.slice(titleStart).trimEnd();
  return { taskId: identity[1], title, checked: marker?.[1] !== undefined && marker[1] !== ' ', titleStart, titleEnd: before.length, text };
}

export function replacePlanTaskTitle(line: PlanTaskSourceLine, title: string): string {
  const encoded = title.replace(/\r?\n/g, '<br/>');
  return line.text.slice(0, line.titleStart) + encoded + line.text.slice(line.titleEnd);
}

function planLineIndices(lines: string[]): number[] {
  const result: number[] = [];
  const fences: { kind: string; name: string }[] = [];
  let code: { char: string; length: number } | null = null;
  for (let index = 0; index < lines.length; index++) {
    const text = lines[index];
    if (code) {
      if (new RegExp('^\\s*' + (code.char === '`' ? '`' : '~') + '{' + code.length + ',}\\s*$').test(text)) code = null;
      continue;
    }
    if (!fences.length) {
      const open = /^\s*(`{3,}|~{3,})(?:\s*\S*)?\s*$/.exec(text);
      if (open) { code = { char: open[1][0], length: open[1].length }; continue; }
    }
    const open = /^:::\s*(\S+)(.*)$/.exec(text);
    if (open) { fences.push({ name: open[1], kind: open[1] === 'plan' ? 'plan' : open[1] }); continue; }
    if (/^:::\s*$/.test(text)) { fences.pop(); continue; }
    if (fences[fences.length - 1]?.kind === 'plan') result.push(index);
  }
  return result;
}

export function listPlanTaskRefs(source: string): { taskId: string; title: string; checked: boolean }[] {
  const lines = source.split('\n');
  const refs: { taskId: string; title: string; checked: boolean }[] = [];
  for (const index of planLineIndices(lines)) {
    const parsed = planTaskSourceLine(lines[index]);
    if (parsed) refs.push({ taskId: parsed.taskId, title: parsed.title, checked: parsed.checked });
  }
  return refs;
}

/** 打开文档或从服务端重新载入时，把任务数据库里的标题同步进源文本中的缓存行。 */
export function reconcilePlanTaskTitles(source: string, titles: ReadonlyMap<string, string>): string {
  const lines = source.split('\n');
  let changed = false;
  for (const index of planLineIndices(lines)) {
    const parsed = planTaskSourceLine(lines[index]);
    if (!parsed) continue;
    const title = titles.get(parsed.taskId);
    if (title === undefined || title === parsed.title) continue;
    lines[index] = replacePlanTaskTitle(parsed, title);
    changed = true;
  }
  return changed ? lines.join('\n') : source;
}

export interface TextProjectionOptions {
  /** 把事项身份解析成标题（计划框内的事项在库里存标题，不在文档树里）。 */
  taskTitle?: (taskId: string) => string | undefined;
}
export interface FromTextContext {
  /** 上一次的文档树：用于沿用事项引用的 nodeId / 草稿版本，并给新写的事项行分配稳定的 taskId。 */
  previous?: EditorNode;
  taskTitle?: (taskId: string) => string | undefined;
  taskVersion?: (taskId: string) => number | undefined;
}
interface PrevRef {
  taskId: string;
  nodeId?: string;
  draftTitle?: string;
  draftVersion?: number | null;
  groupId?: string;
  used: boolean;
}
interface ParseState {
  byId: Map<string, PrevRef>;
  prev: PrevRef[];
  taskTitle?: (taskId: string) => string | undefined;
  taskVersion?: (taskId: string) => number | undefined;
  groupId?: string;
}
const encodeTitle = (text: string) => text.replaceAll('\n', '<br/>');
const decodeTitle = (text: string) => text.replaceAll('<br/>', '\n');

const FENCE_NAMES: Record<string, string> = { recordGroup: 'plan' };
const isBlank = (line: string) => line.trim() === '';
const escape = (text: string, pattern = INLINE_SPECIAL) => text.replace(pattern, '\\$1');
const unescape = (text: string) => text.replace(/\\(.)/g, '$1');
const spaces = (count: number) => ' '.repeat(count);

function sortMarks(marks: EditorNode['marks']): EditorNode['marks'] {
  return marks?.length ? [...marks].sort((a, b) => MARK_ORDER.indexOf(a.type) - MARK_ORDER.indexOf(b.type)) : undefined;
}

function minimalInlineEscape(char: string, index: number, text: string): string {
  if (char === '\\') return '\\\\';
  if (char === '`') return '\\`';
  // 字面量 <br/> 不能被重新读成硬换行。
  if (char === '<' && /^br\s*\/?>/i.test(text.slice(index + 1, index + 6))) return '\\<';
  return char;
}

function markSignature(mark: { type: string; attrs?: Record<string, unknown> }): string {
  return mark.type + (mark.type === 'link' ? ':' + String(mark.attrs?.href ?? '') : '');
}

/** 用项目自己的行内解析器检查序列化结果，防止为了少转义而把字面量重新变成结构。 */
function inlineEquivalent(source: string, text: string, spans: InlineStyleSpan[]): boolean {
  const expected: Set<string>[] = Array.from({ length: text.length }, () => new Set());
  for (const span of spans) for (let index = Math.max(0, span.from); index < Math.min(text.length, span.to); index++) expected[index].add(markSignature(span));
  let actual = '';
  const actualMarks: Set<string>[] = [];
  for (const node of parseInline(source)) {
    if (node.type === 'hardBreak' || node.type === 'image') return false;
    if (node.type !== 'text') return false;
    const signatures = (node.marks ?? []).map(markSignature);
    for (const char of node.text ?? '') {
      // 以 UTF-16 code unit 对齐，和 serializeInlineMarkdown 的索引保持一致。
      const codeUnits = char.length === 1 ? [char] : char.split('');
      for (const unit of codeUnits) { actual += unit; actualMarks.push(new Set(signatures)); }
    }
  }
  if (actual !== text) return false;
  for (let index = 0; index < text.length; index++) {
    const left = expected[index];
    const right = actualMarks[index];
    if (!left || !right || left.size !== right.size) return false;
    for (const value of left) if (!right.has(value)) return false;
  }
  return true;
}

const inlineSerializeVariants: { italic: '*' | '_'; bold: '**' | '__'; escape: typeof escapeInlineLiteral }[] = [
  { italic: '*', bold: '**', escape: minimalInlineEscape },
  { italic: '_', bold: '**', escape: minimalInlineEscape },
  { italic: '*', bold: '__', escape: minimalInlineEscape },
  { italic: '_', bold: '__', escape: minimalInlineEscape },
  { italic: '*', bold: '**', escape: escapeInlineLiteral },
  { italic: '_', bold: '**', escape: escapeInlineLiteral },
  { italic: '*', bold: '__', escape: escapeInlineLiteral },
  { italic: '_', bold: '__', escape: escapeInlineLiteral }
];

function serializeInlineChunk(text: string, spans: InlineStyleSpan[]): string {
  let fallback = '';
  for (const variant of inlineSerializeVariants) {
    const result = serializeInlineMarkdown(text, spans, variant);
    fallback = result.source;
    if (inlineEquivalent(result.source, text, spans)) return result.source;
  }
  return fallback;
}

function serializeInlineNodes(nodes: EditorNode[]): string {
  let output = '';
  let text = '';
  let spans: InlineStyleSpan[] = [];
  const flush = () => {
    if (!text) return;
    output += serializeInlineChunk(text, spans);
    text = '';
    spans = [];
  };
  const visit = (node: EditorNode) => {
    if (node.type === 'text') {
      const from = text.length;
      text += node.text ?? '';
      for (const mark of node.marks ?? []) {
        if (mark.type === 'link' || WRAP[mark.type]) spans.push({ type: mark.type, ...(mark.type === 'link' ? { attrs: { href: String(mark.attrs?.href ?? '') } } : {}), from, to: text.length });
      }
      return;
    }
    if (node.type === 'hardBreak') { flush(); output += '<br/>'; return; }
    if (node.type === 'image') { flush(); output += imageText(node); return; }
    for (const child of node.content ?? []) visit(child);
  };
  for (const node of nodes) visit(node);
  flush();
  return output;
}

const inline = (nodes: EditorNode[] | undefined) => serializeInlineNodes(nodes ?? []);

export interface ImageMarkdown {
  src: string;
  alt: string;
  title?: string;
  width?: number;
}

/** 图片写成 Obsidian/Markdown 通用形式：`![alt](src "title"){width=320}`。 */
export function imageMarkdown(image: ImageMarkdown): string {
  const width = Number(image.width);
  const sized = Number.isFinite(width) && width > 0 ? '{width=' + width + '}' : '';
  const title = typeof image.title === 'string' && image.title !== '' ? ' "' + image.title.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, ' ') + '"' : '';
  return '![' + escape(image.alt ?? '') + '](' + image.src + title + ')' + sized;
}

/** 解析单行图片 Markdown；不是图片返回 null（供文本投影和 CodeMirror 部件共用）。 */
export function parseImageText(source: string): ImageMarkdown | null {
  const match = /^!\[((?:[^\\\]]|\\.)*)\]\(([^)\n]*)\)(?:\{width=(\d+)\})?$/.exec(source);
  if (!match) return null;
  let target = match[2];
  let title: string | undefined;
  const titled = /^(.*?)\s+"((?:[^"\\]|\\.)*)"\s*$/.exec(target);
  if (titled) { target = titled[1]; title = titled[2].replace(/\\(.)/g, '$1'); }
  const width = Number(match[3]);
  return {
    src: target,
    alt: unescape(match[1]),
    ...(title !== undefined && title !== '' ? { title } : {}),
    ...(Number.isFinite(width) && width > 0 ? { width } : {})
  };
}

function imageText(node: EditorNode): string {
  return imageMarkdown({
    src: String(node.attrs?.src ?? ''),
    alt: String(node.attrs?.alt ?? ''),
    ...(typeof node.attrs?.title === 'string' && node.attrs.title ? { title: node.attrs.title } : {}),
    ...(node.attrs?.width != null ? { width: Number(node.attrs.width) } : {})
  });
}

function attributeText(attrs: Record<string, unknown> | undefined): string {
  const parts: string[] = [];
  for (const [key, value] of Object.entries(attrs ?? {})) {
    if (value === null || value === undefined || TRANSIENT.has(key)) continue;
    const simple = typeof value === 'string' && /^[^\s",{}[\]]+$/.test(value);
    parts.push(key + '=' + (simple ? value : JSON.stringify(value)));
  }
  return parts.length ? ' ' + parts.join(' ') : '';
}

function readAttributes(source: string): Record<string, Json> | undefined {
  const attrs: Record<string, Json> = {};
  for (const match of source.matchAll(/([A-Za-z_][\w-]*)=("(?:[^"\\]|\\.)*"|\[[^\]]*\]|\{[^}]*\}|[^\s]*)/g)) {
    const raw = match[2];
    if (/^["[{]/.test(raw)) { try { attrs[match[1]] = JSON.parse(raw); continue; } catch { /* 按字符串处理 */ } }
    if (/^(true|false|null|-?\d+(\.\d+)?)$/.test(raw)) { attrs[match[1]] = JSON.parse(raw); continue; }
    attrs[match[1]] = raw;
  }
  return Object.keys(attrs).length ? attrs : undefined;
}

function quote(body: string[], prefix: string): string[] {
  return body.map(line => (isBlank(line) ? prefix : prefix + ' ' + line));
}

/** 段落首字符若会被读成块标记，加一个反斜杠保护，避免文本被解析成结构。 */
const guard = (text: string) => (/^([-+>|#!]|\*(?=\s|$)|\d{1,9}[.)]|:::|`{3}|~{3}|---+)/.test(text) ? '\\' + text : text);

function block(node: EditorNode, options?: TextProjectionOptions): string[] {
  switch (node.type) {
    case 'paragraph': return [guard(inline(node.content))];
    case 'heading': return ['#'.repeat(Math.min(6, Number(node.attrs?.level) || 1)) + ' ' + inline(node.content)];
    case 'horizontalRule': return ['---'];
    case 'codeBlock': {
      const body = (node.content ?? []).map(child => child.text ?? '').join('');
      return ['```' + String(node.attrs?.language ?? ''), ...body.split('\n'), '```'];
    }
    case 'blockquote': return quote(blocks(node.content, options), '>');
    case 'callout': return ['> [!' + String(node.attrs?.icon ?? '💡').replaceAll('\n', ' ') + ']', ...quote(blocks(node.content, options), '>')];
    case 'taskReference': {
      const taskId = String(node.attrs?.taskId ?? '');
      const title = typeof node.attrs?.draftTitle === 'string' ? node.attrs.draftTitle : options?.taskTitle?.(taskId);
      if (typeof title === 'string') return ['- [ ] ' + encodeTitle(title) + ' ^t=' + taskId];
      // 已删除/不可用的事项：有标题解析上下文时直接隐藏，不能把内部 ^t= 锚点当正文露给用户。
      // 没有解析上下文时仍保留占位行，供结构往返测试和纯文本投影使用。
      return options?.taskTitle ? [] : ['- ^t=' + taskId];
    }
    case 'image': return [imageText(node)];
    case 'childDocument': return [fenceFor(node), ':::'];
    case 'habitDefinitionReference': return [fenceFor(node), ':::'];
    case 'calendarView': return [fenceFor(node), ':::'];
    case 'recordView': return [fenceFor(node), ':::'];
    case 'documentCollection': return [fenceFor(node), ':::'];
    case 'recordGroup': case 'columns': case 'column':
      return [fenceFor(node), ...blocks(node.content, options), ':::'];
    case 'bulletList': case 'orderedList': case 'taskList': {
      const lines: string[] = [];
      (node.content ?? []).forEach((item, index) => {
        const start = Number(node.attrs?.start ?? 1) || 1;
        const marker = node.type === 'orderedList' ? (start + index) + '. ' : node.type === 'taskList' ? '- [' + (item.attrs?.checked ? 'x' : ' ') + '] ' : '- ';
        const identity = node.type === 'taskList' && item.attrs?.taskId ? ' ^t=' + String(item.attrs.taskId) : '';
        const body = blocks(item.content, options);
        const [first = '', ...rest] = body;
        lines.push(marker + first + identity, ...rest.map(line => (isBlank(line) ? '' : spaces(2) + line)));
      });
      return lines;
    }
    case 'table': {
      const rows = (node.content ?? []).map(row => (row.content ?? []).map(cell => cellText(cell)));
      if (!rows.length) return [];
      const width = Math.max(1, ...rows.map(row => row.length));
      const fill = (row: string[]) => [...row, ...Array(width - row.length).fill('')];
      // 对齐信息按列取第一个非空值（Tiptap 的表格表头节点可能不保留 align 属性）。
      const aligns: string[] = [];
      for (const row of node.content ?? []) {
        (row.content ?? []).forEach((cell, index) => {
          const align = cell.attrs?.align;
          if (!aligns[index] && align) aligns[index] = String(align);
        });
      }
      const separator = Array.from({ length: width }, (_, index) => {
        const align = aligns[index];
        return align === 'left' ? ':---' : align === 'center' ? ':---:' : align === 'right' ? '---:' : '---';
      });
      return ['| ' + fill(rows[0]).join(' | ') + ' |', '| ' + separator.join(' | ') + ' |', ...rows.slice(1).map(row => '| ' + fill(row).join(' | ') + ' |')];
    }
    default:
      return node.content?.length ? [fenceFor(node), ...blocks(node.content, options), ':::'] : [fenceFor(node), ':::'];
  }
}

const fenceFor = (node: EditorNode) => ':::' + ' ' + (FENCE_NAMES[node.type] ?? node.type) + attributeText(node.attrs);
const cellText = (cell: EditorNode) => (cell.content ?? []).map(child => inline(child.content).replaceAll('|', '\\|')).join('<br>');
const blocks = (nodes: EditorNode[] | undefined, options?: TextProjectionOptions): string[] => (nodes ?? []).flatMap(node => block(node, options));

export function toText(node: EditorNode, options?: TextProjectionOptions): string {
  return blocks(node.content, options).join('\n');
}

export function fromText(source: string, context?: FromTextContext): EditorNode {
  return { type: 'doc', content: parseBlocks(source.replaceAll('\r\n', '\n').split('\n'), parseState(context)) };
}

function parseState(context?: FromTextContext): ParseState {
  const refs: PrevRef[] = [];
  const visit = (node: EditorNode, groupId?: string) => {
    let current = groupId;
    if (node.type === 'recordGroup') current = String(node.attrs?.groupId ?? '');
    if (node.type === 'taskReference') {
      refs.push({
        taskId: String(node.attrs?.taskId ?? ''),
        ...(typeof node.attrs?.nodeId === 'string' ? { nodeId: node.attrs.nodeId } : {}),
        ...(typeof node.attrs?.draftTitle === 'string' ? { draftTitle: node.attrs.draftTitle } : {}),
        draftVersion: node.attrs?.draftVersion === undefined ? undefined : (node.attrs.draftVersion as number | null),
        ...(current ? { groupId: current } : {}),
        used: false
      });
      return;
    }
    node.content?.forEach(child => visit(child, current));
  };
  if (context?.previous) visit(context.previous);
  return { prev: refs, byId: new Map(refs.map(ref => [ref.taskId, ref])), taskTitle: context?.taskTitle, taskVersion: context?.taskVersion };
}

function takeFence(source: string[], start: number): { inner: string[]; end: number } {
  let depth = 0;
  for (let index: number = start; index < source.length; index++) {
    if (/^:::\s*\S/.test(source[index])) depth++;
    else if (/^:::\s*$/.test(source[index]) && --depth === 0) return { inner: source.slice(start + 1, index), end: index };
  }
  return { inner: source.slice(start + 1), end: source.length - 1 };
}

function takeIndented(source: string[], start: number): { inner: string[]; end: number } {
  const inner: string[] = [];
  let index = start;
  for (; index < source.length; index++) {
    if (/^ {2}/.test(source[index])) { inner.push(source[index].slice(2)); continue; }
    if (isBlank(source[index]) && /^ {2}/.test(source[index + 1] ?? '')) { inner.push(''); continue; }
    break;
  }
  return { inner, end: index - 1 };
}

function parseFence(name: string, attrs: Record<string, Json> | undefined, inner: string[], state: ParseState): EditorNode {
  const atom = ATOM_FENCES[name];
  if (atom) return { type: atom, attrs: attrs ?? {} };
  const type = name === 'plan' ? 'recordGroup' : name;
  if (type === 'recordGroup') {
    const content = parsePlanItems(inner, state, typeof attrs?.groupId === 'string' ? attrs.groupId : undefined);
    return { type, ...(attrs ? { attrs } : {}), ...(content.length ? { content } : {}) };
  }
  const content = parseBlocks(inner, state);
  return { type, ...(attrs ? { attrs } : {}), ...(content.length ? { content } : {}) };
}

/** 计划框内一行一个事项：纯文本标题（不解析行内格式），行尾 `^t=<taskId>` 锚定身份。 */
function parsePlanItems(inner: string[], state: ParseState, groupId?: string): EditorNode[] {
  const previous = state.groupId;
  state.groupId = groupId;
  try {
    const usedIds = new Set<string>();
    for (const line of inner) {
      const identity = /\^t=([\w-]+)\s*$/.exec(line);
      if (identity) usedIds.add(identity[1]);
    }
    for (const id of usedIds) {
      const ref = state.byId.get(id);
      if (ref) ref.used = true;
    }
    const out: EditorNode[] = [];
    for (const line of inner) {
      if (isBlank(line)) continue;
      const task = /^\s*(?:[-*+]|\d{1,9}[.)])\s+(?:\[([ xX])\]\s*)?(.*)$/.exec(line);
      const raw = task ? task[2] : line.trim();
      const identity = /\s*\^t=([\w-]+)\s*$/.exec(raw);
      const title = decodeTitle((identity ? raw.slice(0, identity.index) : raw).replace(/\s+$/, ''));
      if (identity) {
        const taskId = identity[1];
        const prev = state.byId.get(taskId);
        const known = state.taskTitle?.(taskId);
        let draftTitle: string | undefined;
        if (title !== '' && (known === undefined || title !== known)) draftTitle = title;
        const draftVersion = draftTitle === undefined ? undefined : (prev?.draftVersion ?? state.taskVersion?.(taskId) ?? null);
        out.push({
          type: 'taskReference',
          attrs: {
            nodeId: prev?.nodeId ?? randomId(),
            taskId,
            ...(draftTitle !== undefined ? { draftTitle, draftVersion } : {})
          }
        });
        continue;
      }
      // 文本里没有 `^t=` 的新事项行：沿用上一次文档树里同标题/同序号的未保存事项身份，避免每次按键都新建事项。
      const match = state.prev.find(ref => !ref.used && typeof ref.draftTitle === 'string' && (groupId === undefined || ref.groupId === groupId) && ref.draftTitle === title)
        ?? state.prev.find(ref => !ref.used && typeof ref.draftTitle === 'string' && (groupId === undefined || ref.groupId === groupId));
      if (match) match.used = true;
      const taskId = match?.taskId ?? randomId();
      const draftVersion = match ? (match.draftVersion ?? state.taskVersion?.(taskId) ?? null) : null;
      out.push({
        type: 'taskReference',
        attrs: { nodeId: match?.nodeId ?? randomId(), taskId, draftTitle: title, draftVersion }
      });
    }
    return out;
  } finally {
    state.groupId = previous;
  }
}

const randomId = () => globalThis.crypto.randomUUID();

function parseBlocks(source: string[], state: ParseState): EditorNode[] {
  const out: EditorNode[] = [];
  for (let index = 0; index < source.length; index++) {
    const line = source[index];
    if (isBlank(line)) { out.push({ type: 'paragraph' }); continue; }
    const fence = /^:::\s*(\S+)(.*)$/.exec(line);
    if (fence) {
      const taken = takeFence(source, index);
      out.push(parseFence(fence[1], readAttributes(fence[2]), taken.inner, state));
      index = taken.end;
      continue;
    }
    if (/^:::\s*$/.test(line)) continue;
    const code = /^(`{3,}|~{3,})\s*(.*)$/.exec(line);
    if (code) {
      const close = new RegExp('^' + code[1][0] + '{' + code[1].length + ',}\\s*$');
      let cursor = index + 1;
      while (cursor < source.length && !close.test(source[cursor])) cursor++;
      const body = source.slice(index + 1, cursor);
      out.push({ type: 'codeBlock', attrs: { language: code[2].trim() || null }, ...(body.length ? { content: [{ type: 'text', text: body.join('\n') }] } : {}) });
      index = cursor;
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) { out.push({ type: 'heading', attrs: { level: heading[1].length }, content: parseInline(heading[2]) }); continue; }
    if (/^---+\s*$/.test(line)) { out.push({ type: 'horizontalRule' }); continue; }
    if (/^>/.test(line)) {
      let cursor = index;
      const body: string[] = [];
      while (cursor < source.length && /^>/.test(source[cursor])) {
        const inner = source[cursor].replace(/^> ?/, '');
        // 标注的 `[!图标]` 行开启新块，不能并进上一段引用。
        if (body.length && /^\[!.*\]$/.test(inner)) break;
        body.push(inner); cursor++;
      }
      const callout = /^\[!(.*)\]$/.exec(body[0] ?? '');
      if (callout) out.push({ type: 'callout', attrs: { icon: callout[1] || '💡' }, content: parseBlocks(body.slice(1), state) });
      else out.push({ type: 'blockquote', content: parseBlocks(body, state) });
      index = cursor - 1;
      continue;
    }
    if (/^!\[/.test(line)) { out.push(imageFrom(line)); continue; }
    // 事项引用在投影里只有身份没有标题（标题来自数据库），单列一种行。
    const reference = /^-[ \t]+\^t=([\w-]+)\s*$/.exec(line);
    if (reference) { out.push({ type: 'taskItem', attrs: { checked: false, taskId: reference[1] } }); continue; }
    if (/^([-*+]|\d{1,9}[.)])\s+/.test(line)) {
      const items: EditorNode[] = [];
      let cursor = index;
      const ordered = /^\d/.test(line);
      while (cursor < source.length) {
        const head = /^([-*+]|\d{1,9}[.)])\s+(.*)$/.exec(source[cursor]);
        if (!head || ordered !== /^\d/.test(head[1])) break;
        const taken = takeIndented(source, cursor + 1);
        const task = /^\[([ xX])\]\s?(.*)$/.exec(head[2]);
        if (task) {
          const identity = /\s*\^t=([\w-]+)\s*$/.exec(task[2]);
          const title = identity ? task[2].slice(0, identity.index) : task[2];
          items.push({ type: 'taskItem', attrs: { checked: task[1] !== ' ', ...(identity ? { taskId: identity[1] } : {}) }, content: parseBlocks([title, ...taken.inner], state) });
        } else items.push({ type: 'listItem', content: parseBlocks([head[2], ...taken.inner], state) });
        cursor = taken.end + 1;
      }
      const start = Number(/^(\d{1,9})/.exec(line)?.[1] ?? 1);
      // 连续行里混着待办与普通条目时按类型切分成多个列表，保持结构可逆。
      for (let cursor2 = 0; cursor2 < items.length; cursor2++) {
        const first = items[cursor2];
        const run = [first];
        while (cursor2 + 1 < items.length && items[cursor2 + 1].type === first.type) run.push(items[++cursor2]);
        const type = ordered ? 'orderedList' : first.type === 'taskItem' ? 'taskList' : 'bulletList';
        out.push({ type, ...(ordered ? { attrs: { start: start + cursor2 - run.length + 1 } } : {}), content: run });
      }
      index = cursor - 1;
      continue;
    }
    if (/^\|/.test(line)) {
      const rows: EditorNode[] = [];
      let cursor = index;
      let offset = 0;
      let aligns: (string | null)[] = [];
      while (cursor < source.length && /^\|/.test(source[cursor])) {
        const row = source[cursor];
        cursor++;
        offset++;
        if (offset === 2 && /^\|[\s|:-]+\|?\s*$/.test(row)) {
          aligns = row.replace(/^\|/, '').replace(/\|\s*$/, '').split('|').map(part => {
            const text = part.trim();
            if (/^:.*:$/.test(text)) return 'center';
            if (/^:/.test(text)) return 'left';
            if (/:$/.test(text)) return 'right';
            return null;
          });
          continue;
        }
        // 空行（如 `|  |  |`）也是数据行：只有第二行才可能是分隔行。
        const cells = row.replace(/^\|/, '').replace(/\|\s*$/, '').split(/(?<!\\)\|/).map(part => part.trim().replace(/\\\|/g, '|'));
        rows.push({
          type: 'tableRow',
          content: cells.map((part, cellIndex) => ({
            type: rows.length ? 'tableCell' : 'tableHeader',
            ...(aligns[cellIndex] ? { attrs: { align: aligns[cellIndex] } } : {}),
            content: part.split('<br>').map(text => paragraph(text))
          }))
        });
      }
      out.push({ type: 'table', content: rows });
      index = cursor - 1;
      continue;
    }
    out.push(paragraph(line));
  }
  return out;
}

const paragraph = (source: string): EditorNode => {
  const content = parseInline(source);
  return { type: 'paragraph', ...(content.length ? { content } : {}) };
};

function imageFrom(source: string): EditorNode {
  const image = parseImageText(source);
  if (!image) return paragraph(source);
  return { type: 'image', attrs: { src: image.src, alt: image.alt, ...(image.title ? { title: image.title } : {}), ...(image.width ? { width: image.width } : {}) } };
}

function parseInline(source: string, marks: EditorNode['marks'] = []): EditorNode[] {
  const out: EditorNode[] = [];
  let buffer = '';
  const withMarks = (): EditorNode['marks'] => sortMarks(marks.map(mark => ({ ...mark })));
  const flush = () => {
    if (!buffer) return;
    out.push({ type: 'text', text: buffer, ...(marks.length ? { marks: withMarks() } : {}) });
    buffer = '';
  };
  for (let index = 0; index < source.length; index++) {
    const char = source[index];
    if (char === '\\' && index + 1 < source.length) { buffer += source[index + 1]; index++; continue; }
    if (source.startsWith('<br/>', index)) { flush(); out.push({ type: 'hardBreak' }); index += 4; continue; }
    const pair = source.startsWith('**', index) ? '**' : source.startsWith('__', index) ? '__' : source.startsWith('~~', index) ? '~~' : source.startsWith('==', index) ? '==' : null;
    if (pair) {
      const close = findClose(source, index + pair.length, pair);
      if (close > 0) { flush(); out.push(...parseInline(source.slice(index + pair.length, close), [...marks, { type: pair === '**' || pair === '__' ? 'bold' : pair === '~~' ? 'strike' : 'highlight' }])); index = close + pair.length - 1; continue; }
    }
    if (char === '*' || char === '_') {
      const previous = source[index - 1] ?? '';
      const following = source[index + 1] ?? '';
      const word = /[\p{L}\p{N}]/u;
      // CommonMark：下划线强调不能出现在词中，且强调符号内侧不能紧跟空白。
      const blocked = following === '' || /\s/.test(following) || (char === '_' && word.test(previous));
      if (!blocked) {
        const close = char === '_' ? findUnderscoreClose(source, index + 1) : findClose(source, index + 1, '*');
        if (close > 0) { flush(); out.push(...parseInline(source.slice(index + 1, close), [...marks, { type: 'italic' }])); index = close; continue; }
      }
    }
    if (char === '`') {
      let length = 1;
      while (source[index + length] === '`') length++;
      let close = -1;
      for (let cursor = index + length; cursor < source.length;) {
        if (source[cursor] !== '`') { cursor++; continue; }
        let run = 1;
        while (source[cursor + run] === '`') run++;
        if (run === length) { close = cursor; break; }
        cursor += run;
      }
      if (close > 0) {
        let body = source.slice(index + length, close);
        if (body.length >= 2 && body.startsWith(' ') && body.endsWith(' ') && body.trim() !== '') body = body.slice(1, -1);
        flush(); out.push({ type: 'text', text: body, marks: sortMarks([...marks, { type: 'code' }]) }); index = close + length - 1; continue;
      }
    }
    if (char === '[') {
      const close = findClose(source, index + 1, ']');
      const target = close > 0 && source[close + 1] === '(' ? source.indexOf(')', close + 2) : -1;
      if (close > 0 && target > 0) {
        flush();
        out.push(...parseInline(source.slice(index + 1, close), [...marks, { type: 'link', attrs: { href: source.slice(close + 2, target) } }]));
        index = target; continue;
      }
    }
    buffer += char;
  }
  flush();
  return out;
}

function findClose(source: string, start: number, token: string): number {
  for (let index = start; index < source.length; index++) {
    if (source[index] === '\\') { index++; continue; }
    if (source.startsWith(token, index) && (token !== '*' || !/\s/.test(source[index - 1] ?? ''))) return index;
  }
  return -1;
}

function findUnderscoreClose(source: string, start: number): number {
  const word = /[\p{L}\p{N}]/u;
  for (let index = start; index < source.length; index++) {
    if (source[index] === '\\') { index++; continue; }
    if (source[index] === '_' && !/\s/.test(source[index - 1] ?? '') && !word.test(source[index + 1] ?? '')) return index;
  }
  return -1;
}
