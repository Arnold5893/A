/**
 * 单行任务 / 列表语法。
 *
 * 计划框标题缓存、源码投影、Live Preview 装饰、回车续行、删除边界和草稿判定
 * 都必须从这一份解析结果出发，禁止在各层再写一套等价正则。
 */

export type ListMarkerKind = 'bullet' | 'ordered';

export interface TaskLineParts {
  text: string;
  indent: string;
  marker: string | null;
  markerKind: ListMarkerKind | null;
  markerFrom: number;
  markerGap: string;
  checkbox: { char: ' ' | 'x' | 'X'; checked: boolean; from: number; to: number } | null;
  checkboxGap: string;
  /** 结构前缀结束位置；是标题文本的可编辑起点。 */
  prefixEnd: number;
  title: string;
  titleFrom: number;
  titleTo: number;
  /** 标题和行尾锚点之间的空白；无锚点时是行尾空白。 */
  titleGap: string;
  anchor: { taskId: string; from: number; to: number } | null;
  anchorTrailing: string;
  hasListMarker: boolean;
  hasCheckbox: boolean;
  hasAnchor: boolean;
}

export interface PlanTaskLineInfo {
  taskId: string | null;
  title: string;
  checked: boolean;
  hasCheckbox: boolean;
  hasListMarker: boolean;
}

export interface PlanTaskSourceLine extends PlanTaskLineInfo {
  taskId: string;
  text: string;
}

// 分组：1 缩进，2 列表符号，3 符号后空白，4 复选框字符，5 复选框后空白，6 标题。
const LIST_BODY = /^([ \t]*)(?:([-*+]|\d{1,9}[.)])([ \t]+)(?:\[([ xX])\]([ \t]*))?)?(.*)$/;
const ANCHOR = /\^t=([\w-]+)([ \t]*)$/;

/**
 * 解析一行 Markdown 列表 / 待办 / 计划行。普通文本也会返回标题，便于计划框容忍旧数据。
 * 锚点必须位于行尾且前面有空白；没有锚点时 `^t=` 只是标题文本的一部分。
 */
export function parseTaskLine(text: string): TaskLineParts | null {
  if (!text.trim()) return null;
  const anchorMatch = ANCHOR.exec(text);
  let anchor: TaskLineParts['anchor'] = null;
  let anchorTrailing = '';
  let bodyEnd = text.length;
  if (anchorMatch) {
    const tokenFrom = anchorMatch.index;
    if (tokenFrom > 0 && /[ \t]/.test(text[tokenFrom - 1])) {
      const taskId = anchorMatch[1];
      anchor = { taskId, from: tokenFrom, to: tokenFrom + 3 + taskId.length };
      anchorTrailing = anchorMatch[2] ?? '';
      bodyEnd = tokenFrom;
      while (bodyEnd > 0 && /[ \t]/.test(text[bodyEnd - 1])) bodyEnd--;
    }
  }
  const body = text.slice(0, bodyEnd);
  const match = LIST_BODY.exec(body);
  if (!match) return null;
  const indent = match[1] ?? '';
  const marker = match[2] ?? null;
  const markerGap = match[3] ?? '';
  const checkboxChar = match[4] as ' ' | 'x' | 'X' | undefined;
  const checkboxGap = match[5] ?? '';
  const titleRaw = match[6] ?? '';
  const titleTrimmed = titleRaw.replace(/[ \t]+$/, '');
  const titleTrailing = titleRaw.slice(titleTrimmed.length);
  const markerFrom = indent.length;
  const markerTo = marker === null ? markerFrom : markerFrom + marker.length;
  const checkboxFrom = markerTo + markerGap.length;
  const checkbox = checkboxChar === undefined ? null : {
    char: checkboxChar,
    checked: checkboxChar !== ' ',
    from: checkboxFrom,
    to: checkboxFrom + 3
  };
  let prefixEnd = match[0].length - titleRaw.length;
  const title = titleTrimmed;
  let titleFrom = prefixEnd;
  let titleTo = titleFrom + title.length;
  let titleGap = titleTrailing;
  if (anchor) {
    titleGap = text.slice(titleTo, anchor.from);
    // 空标题时，只有在至少有“标题后空格 + 锚点前空格”两个空白时，才把第一个留给前缀。
    // 只有一个空白时留给锚点前，光标停在它之前，输入即使紧贴复选框也不会吞掉锚点分隔符。
    if (title === '' && titleGap.length > 1 && prefixEnd === bodyEnd) {
      prefixEnd += 1;
      titleFrom += 1;
      titleTo += 1;
      titleGap = titleGap.slice(1);
    }
  }
  return {
    text,
    indent,
    marker,
    markerKind: marker === null ? null : /^\d/.test(marker) ? 'ordered' : 'bullet',
    markerFrom,
    markerGap,
    checkbox,
    checkboxGap,
    prefixEnd,
    title,
    titleFrom,
    titleTo,
    titleGap,
    anchor,
    anchorTrailing,
    hasListMarker: marker !== null,
    hasCheckbox: checkbox !== null,
    hasAnchor: anchor !== null
  };
}

export function planTaskLineInfo(text: string): PlanTaskLineInfo {
  const parsed = parseTaskLine(text);
  return parsed
    ? {
        taskId: parsed.anchor?.taskId ?? null,
        title: parsed.title,
        checked: parsed.checkbox?.checked ?? false,
        hasCheckbox: parsed.hasCheckbox,
        hasListMarker: parsed.hasListMarker
      }
    : { taskId: null, title: '', checked: false, hasCheckbox: false, hasListMarker: false };
}

export function planTaskSourceLine(text: string): PlanTaskSourceLine | null {
  const parsed = parseTaskLine(text);
  if (!parsed?.anchor) return null;
  return {
    taskId: parsed.anchor.taskId,
    title: parsed.title,
    checked: parsed.checkbox?.checked ?? false,
    hasCheckbox: parsed.hasCheckbox,
    hasListMarker: parsed.hasListMarker,
    text: parsed.text
  };
}

/** 回写标题时重建整行，保留缩进、列表符号、复选框状态和锚点；同时修复旧数据里丢失的 `- [ ]`。 */
export function replacePlanTaskTitle(line: PlanTaskSourceLine, title: string): string {
  const parsed = parseTaskLine(line.text);
  if (!parsed?.anchor) return line.text;
  const encoded = title.replace(/\r?\n/g, '<br/>');
  const marker = parsed.marker ?? '-';
  const markerGap = parsed.marker ? (parsed.markerGap || ' ') : ' ';
  const checkbox = parsed.checkbox?.char ?? ' ';
  const prefix = `${parsed.indent}${marker}${markerGap}[${checkbox}]`;
  const body = encoded ? `${prefix} ${encoded}` : prefix;
  return `${body}${encoded ? ' ' : '  '}^t=${parsed.anchor.taskId}${parsed.anchorTrailing}`;
}

/** 列表续行前缀（回车、粘贴续行共用）。有序任务也会递增序号。 */
export function nextTaskLinePrefix(parts: TaskLineParts): string | null {
  if (!parts.marker) return null;
  let marker = parts.marker;
  if (parts.markerKind === 'ordered') {
    const ordered = /^(\d+)([.)])$/.exec(marker);
    if (ordered) marker = `${Number(ordered[1]) + 1}${ordered[2]}`;
  }
  const gap = parts.markerGap || ' ';
  const checkbox = parts.hasCheckbox ? '[ ] ' : '';
  return `${parts.indent}${marker}${gap}${checkbox}`;
}
