/* 纯数据与工具：不导出任何 React 组件，保证 shortcuts.tsx 能热更新 */

export const isMac =
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/i.test(navigator.platform || '');

export const REPLACE_SHORTCUT=isMac?'Mod+Alt+F':'Mod+H';

export const MOD_LABEL = isMac ? '⌘' : 'Ctrl';

export type Combo = { key: string; mod: boolean; shift: boolean; alt: boolean };

const comboCache = new Map<string, Combo>();

const KEY_LABELS: Record<string, string> = {
  ArrowLeft: '←',
  ArrowRight: '→',
  ArrowUp: '↑',
  ArrowDown: '↓',
  Escape: 'Esc',
  Space: 'Space',
};

export function normalizeKey(key: string): string {
  if (key === ' ') return 'Space';
  if (key === 'Esc') return 'Escape';
  if (key === 'Del') return 'Delete';
  if (key.length === 1) return key.toUpperCase();
  return key;
}

export function parseCombo(spec: string): Combo {
  const hit = comboCache.get(spec);
  if (hit) return hit;
  const combo: Combo = { key: '', mod: false, shift: false, alt: false };
  for (const raw of spec.split('+')) {
    const part = raw.trim();
    if (!part) continue;
    const lower = part.toLowerCase();
    if (lower === 'mod' || lower === 'ctrl' || lower === 'cmd') combo.mod = true;
    else if (lower === 'shift') combo.shift = true;
    else if (lower === 'alt' || lower === 'option') combo.alt = true;
    else combo.key = normalizeKey(part);
  }
  comboCache.set(spec, combo);
  return combo;
}

/** 'Mod+Shift+N' → 'Ctrl+Shift+N'；Mac 上 → '⇧⌘N' */
export function displayCombo(spec: string): string {
  const combo = parseCombo(spec);
  const parts: string[] = [];
  if (combo.mod) parts.push(MOD_LABEL);
  if (combo.shift) parts.push(isMac ? '⇧' : 'Shift');
  if (combo.alt) parts.push(isMac ? '⌥' : 'Alt');
  parts.push(KEY_LABELS[combo.key] ?? combo.key);
  return isMac ? parts.join('') : parts.join('+');
}

export interface ShortcutInfo {
  keys: string;
  /** 同一动作的其他按键写法 */
  alts?: string[];
  label: string;
}

export const SHORTCUT_GROUPS: { name: string; items: ShortcutInfo[] }[] = [
  {
    name: '全局',
    items: [
      { keys: 'Mod+K', label: '搜索文档' },
      { keys: 'Mod+F', label: '页内查找' },
      { keys: REPLACE_SHORTCUT, label: '替换当前文档正文' },
      { keys: 'Mod+N', label: '新建文档' },
      { keys: 'Mod+Shift+N', label: '新建文件夹' },
      { keys: 'Mod+,', label: '打开设置' },
      { keys: 'Mod+\\', label: '收起 / 展开侧栏' },
      { keys: 'F1', label: '打开设置中的快捷键' },
      { keys: 'Escape', label: '关闭弹层 / 查找条' },
    ],
  },
  {
    name: '跳转',
    items: [
      {
        keys: 'Mod+1',
        alts: ['Mod+2', 'Mod+3', 'Mod+4'],
        label: '按顺序切换侧栏入口（默认：Today / 日历 / 总记录 / 数据面板）',
      },

    ],
  },
  {
    name: '当前打开的内容',
    items: [
      { keys: 'F2', label: '重命名' },
      {
        keys: '[',
        alts: ['Mod+ArrowLeft', 'Alt+ArrowLeft'],
        label: '上一个（文档 / 日期）',
      },
      {
        keys: ']',
        alts: ['Mod+ArrowRight', 'Alt+ArrowRight'],
        label: '下一个（文档 / 日期）',
      },
    ],
  },
  {
    name: '日历',
    items: [
      { keys: '[', alts: ['Mod+ArrowLeft', 'Alt+ArrowLeft'], label: '上一个时段（月／周／日）' },
      { keys: ']', alts: ['Mod+ArrowRight', 'Alt+ArrowRight'], label: '下一个时段（月／周／日）' },
      { keys: 'T', label: '回到今天' },
      { keys: 'M', label: '月视图' },
      { keys: 'W', label: '周视图' },
      { keys: 'D', label: '日视图' },
    ],
  },
];

/** 输入框里即使带 Mod 也不能抢的键（否则编辑器里的按词移动会失效） */
export function isTypingSensitive(key: string): boolean {
  return key.startsWith('Arrow') || ['Delete', 'Backspace', 'Enter', 'Tab', 'Space'].includes(key);
}
