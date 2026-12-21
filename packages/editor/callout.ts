/**
 * Obsidian 风格的 callout 语法与外观元数据。
 *
 * 源文本、派生节点、Markdown 导入导出和两个编辑器都从这里读取类型/标题/fold
 * 的含义，避免各自维护一套 `[!xxx]` 规则。
 */

export type CalloutIconName =
  | 'pencil' | 'clipboard' | 'info' | 'todo' | 'tip' | 'success' | 'question'
  | 'warning' | 'failure' | 'danger' | 'bug' | 'example' | 'quote';

export interface CalloutDefinition {
  type: string;
  aliases: readonly string[];
  label: string;
  icon: CalloutIconName;
  /** `--callout-color` 使用的 RGB 分量，例如 "68, 138, 255"。 */
  color: string;
}

export interface CalloutAttrs {
  type?: string;
  title?: string | null;
  fold?: '+' | '-' | null;
  /** 旧版本只保存图标 emoji；读取时映射为内置 callout 类型。 */
  icon?: string | null;
}

export interface CalloutHeader {
  type: string;
  title: string | null;
  fold: '+' | '-' | null;
}

export const CALLOUT_TYPES: readonly CalloutDefinition[] = [
  { type: 'note', aliases: [], label: 'Note', icon: 'pencil', color: '68, 138, 255' },
  { type: 'abstract', aliases: ['summary', 'tldr'], label: 'Abstract', icon: 'clipboard', color: '0, 191, 188' },
  { type: 'info', aliases: [], label: 'Info', icon: 'info', color: '0, 184, 212' },
  { type: 'todo', aliases: [], label: 'Todo', icon: 'todo', color: '0, 184, 212' },
  { type: 'tip', aliases: ['hint', 'important'], label: 'Tip', icon: 'tip', color: '0, 191, 165' },
  { type: 'success', aliases: ['check', 'done'], label: 'Success', icon: 'success', color: '8, 185, 78' },
  { type: 'question', aliases: ['help', 'faq'], label: 'Question', icon: 'question', color: '236, 117, 0' },
  { type: 'warning', aliases: ['caution', 'attention'], label: 'Warning', icon: 'warning', color: '236, 117, 0' },
  { type: 'failure', aliases: ['fail', 'missing'], label: 'Failure', icon: 'failure', color: '233, 49, 71' },
  { type: 'danger', aliases: ['error'], label: 'Danger', icon: 'danger', color: '233, 49, 71' },
  { type: 'bug', aliases: [], label: 'Bug', icon: 'bug', color: '233, 49, 71' },
  { type: 'example', aliases: [], label: 'Example', icon: 'example', color: '120, 82, 238' },
  { type: 'quote', aliases: ['cite'], label: 'Quote', icon: 'quote', color: '158, 158, 158' }
];

const NOTE = CALLOUT_TYPES[0];

const LEGACY_ICONS: Record<string, string> = {
  '💡': 'tip',
  '📌': 'note',
  'ℹ️': 'info',
  'ℹ': 'info',
  '✅': 'success',
  '⚠️': 'warning',
  '⚠': 'warning',
  '📝': 'note',
  '⭐': 'tip',
  '❗': 'important'
};

const ICON_PATHS: Record<CalloutIconName, string> = {
  pencil: '<path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"></path><path d="m15 5 4 4"></path>',
  clipboard: '<rect width="8" height="4" x="8" y="2" rx="1" ry="1"></rect><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"></path><path d="M12 11h4"></path><path d="M12 16h4"></path><path d="M8 11h.01"></path><path d="M8 16h.01"></path>',
  info: '<circle cx="12" cy="12" r="10"></circle><path d="M12 16v-4"></path><path d="M12 8h.01"></path>',
  todo: '<path d="M13 5h8"></path><path d="M13 12h8"></path><path d="M13 19h8"></path><path d="m3 17 2 2 4-4"></path><rect x="3" y="4" width="6" height="6" rx="1"></rect>',
  tip: '<path d="M12 3q1 4 4 6.5t3 5.5a1 1 0 0 1-14 0 5 5 0 0 1 1-3 1 1 0 0 0 5 0c0-2-1.5-3-1.5-5q0-2 2.5-4"></path>',
  success: '<path d="M20 6 9 17l-5-5"></path>',
  question: '<circle cx="12" cy="12" r="10"></circle><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"></path><path d="M12 17h.01"></path>',
  warning: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"></path><path d="M12 9v4"></path><path d="M12 17h.01"></path>',
  failure: '<path d="M18 6 6 18"></path><path d="m6 6 12 12"></path>',
  danger: '<path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z"></path>',
  bug: '<path d="M12 20v-9"></path><path d="M14 7a4 4 0 0 1 4 4v3a6 6 0 0 1-12 0v-3a4 4 0 0 1 4-4z"></path><path d="M14.12 3.88 16 2"></path><path d="M21 21a4 4 0 0 0-3.81-4"></path><path d="M21 5a4 4 0 0 1-3.55 3.97"></path><path d="M22 13h-4"></path><path d="M3 21a4 4 0 0 1 3.81-4"></path><path d="M3 5a4 4 0 0 0 3.55 3.97"></path><path d="M6 13H2"></path><path d="m8 2 1.88 1.88"></path><path d="M9 7.13V6a3 3 0 1 1 6 0v1.13"></path>',
  example: '<path d="M3 5h.01"></path><path d="M3 12h.01"></path><path d="M3 19h.01"></path><path d="M8 5h13"></path><path d="M8 12h13"></path><path d="M8 19h13"></path>',
  quote: '<path d="M16 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z"></path><path d="M5 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z"></path>'
};

const ICON_OPEN = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';

export function normalizeCalloutType(value: string): string {
  const token = value.trim().replace(/[\s\[\]\r\n]+/g, '-').replace(/-+/g, '-').slice(0, 64);
  if (!token) return 'note';
  return legacyIconType(token) ?? token;
}

function compactIcon(value: string) {
  return value.trim().replace(/[\uFE0E\uFE0F]/g, '');
}

function legacyIconType(value: string): string | null {
  const compact = compactIcon(value);
  if (!compact) return null;
  for (const [icon, type] of Object.entries(LEGACY_ICONS)) {
    if (compactIcon(icon) === compact) return type;
  }
  return null;
}

function legacyTaskNotesCallout(title: string): { type: string; title: string | null } | null {
  const [first, ...rest] = title.trim().split(/\s+/);
  if (!first) return null;
  const type = legacyIconType(first);
  if (!type) return null;
  return { type, title: rest.join(' ').trim() || null };
}

function titleCase(value: string) {
  return value.trim().replace(/[-_]+/g, ' ').replace(/\b\w/g, char => char.toUpperCase());
}

export function calloutDefinition(type: string | null | undefined): CalloutDefinition {
  const token = normalizeCalloutType(type ?? 'note').toLowerCase();
  for (const definition of CALLOUT_TYPES) {
    if (definition.type === token || definition.aliases.includes(token)) return definition;
  }
  return NOTE;
}

export function calloutDefaultTitle(type: string | null | undefined): string {
  return titleCase(normalizeCalloutType(type ?? 'note'));
}

export function calloutDisplayTitle(attrs: CalloutAttrs | null | undefined): string {
  const normalized = normalizeCalloutAttrs(attrs);
  return normalized.title ?? calloutDefaultTitle(normalized.type);
}

export function normalizeCalloutAttrs(attrs: CalloutAttrs | null | undefined): { type: string; title?: string; fold?: '+' | '-' } {
  const rawType = typeof attrs?.type === 'string' && attrs.type.trim() ? attrs.type : undefined;
  const legacy = typeof attrs?.icon === 'string' ? legacyTaskNotesCallout(attrs.icon) ?? { type: legacyIconType(attrs.icon) ?? 'note', title: null } : null;
  const type = normalizeCalloutType(rawType ?? legacy?.type ?? 'note');
  const existingTitle = typeof attrs?.title === 'string' ? attrs.title.replace(/[\r\n]+/g, ' ').trim() : '';
  const title = existingTitle || (legacy?.title ?? '') || undefined;
  const fold = attrs?.fold === '+' || attrs?.fold === '-' ? attrs.fold : undefined;
  return { type, ...(title ? { title } : {}), ...(fold ? { fold } : {}) };
}

export function parseCalloutHeader(line: string): CalloutHeader | null {
  const match = /^[ \t]*\[!([^\]\s]+)\]([+-])?(?:[ \t]+(.*?))?[ \t]*$/.exec(line);
  if (!match) return null;
  let type = normalizeCalloutType(match[1]);
  let title = (match[3] ?? '').trim() || null;
  if (match[1].toLowerCase() === 'callout') {
    if (title) {
      const legacy = legacyTaskNotesCallout(title);
      if (legacy) {
        type = normalizeCalloutType(legacy.type);
        title = legacy.title;
      }
    }
  }
  return { type, title, fold: (match[2] as '+' | '-' | undefined) ?? null };
}

export function formatCalloutHeader(attrs: CalloutAttrs | null | undefined): string {
  const normalized = normalizeCalloutAttrs(attrs);
  const title = normalized.title?.replace(/\s+/g, ' ').trim();
  return `[!${normalized.type}]${normalized.fold ?? ''}${title ? ` ${title}` : ''}`;
}

export function calloutIconSvg(type: string | null | undefined): string {
  return ICON_OPEN + ICON_PATHS[calloutDefinition(type).icon] + '</svg>';
}
