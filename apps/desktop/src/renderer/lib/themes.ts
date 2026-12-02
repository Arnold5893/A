/**
 * 界面主题色。
 *
 * 两套机制：
 *   1. 预设主题：一组精心调过的语义变量。
 *   2. 自定义：用户只选一个「强调色」，其余变量由该色自动推导（同色相 + 固定明度梯度），
 *      保证任何色相下正文对比度都达标。
 */

export interface ThemeVars {
  '--bg': string;
  '--surface': string;
  '--sidebar': string;
  '--hover': string;
  '--line': string;
  '--line-soft': string;
  '--ink': string;
  '--muted': string;
  '--faint': string;
  '--accent': string;
  '--accent-soft': string;
  '--accent-text': string;
  '--accent-hover': string;
  /** 强调色之上的文字色（深色主题下强调色偏浅，需要深色文字） */
  '--accent-contrast': string;
  '--danger': string;
}

export interface Theme {
  id: string;
  name: string;
  swatch: [string, string, string];
  vars: ThemeVars;
}

/* ───────────────────────── 颜色工具 ───────────────────────── */

/**
 * 从一个强调色推导整套主题。
 *
 * 固定明度梯度，保证：
 *   --ink 对 --bg / --surface ≥ 4.5:1
 *   --muted 对 --surface ≥ 4.5:1
 *   --faint 对 --surface ≥ 3:1
 *   --accent-text 对 --accent-soft ≥ 4.5:1
 */

/* ───────────────────────── 预设主题 ───────────────────────── */

const grays = {
  '--bg': '#ffffff',
  '--surface': '#ffffff',
  '--line': '#e8e8e8',
  '--line-soft': '#f1f1f1',
  '--ink': '#343434',
  '--muted': '#767676',
  '--faint': '#8a8a8a',
  '--danger': '#b64b42',
};

export const themes: Theme[] = [
  {
    id: 'mono',
    name: '黑白',
    swatch: ['#ffffff', '#e9e9e9', '#262626'],
    vars: { ...grays, '--ink':'#262626', '--muted':'#a3a3a3', '--faint':'#b4b4b4', '--line':'#e9e9e9', '--sidebar': '#f7f7f7', '--hover': '#f1f1f1', '--accent': '#262626', '--accent-hover': '#454545', '--accent-contrast': '#ffffff', '--accent-soft': '#ececec', '--accent-text': '#2b2b2b' },
  },
  {
    id: 'ocean',
    name: '海蓝',
    swatch: ['#ffffff', '#dce9f7', '#2f6fa8'],
    vars: { ...grays, '--bg': '#fcfdfe', '--sidebar': '#f2f6fa', '--hover': '#e9f0f7', '--line': '#dbe5ef', '--line-soft': '#eaf0f6', '--ink': '#1c2a38', '--muted': '#5a7085', '--faint': '#7d92a6', '--accent': '#2f6fa8', '--accent-hover': '#255a8b', '--accent-contrast': '#ffffff', '--accent-soft': '#dce9f7', '--accent-text': '#1f4d78' },
  },
  {
    id: 'forest',
    name: '森绿',
    swatch: ['#ffffff', '#dcecdf', '#3e7350'],
    vars: { ...grays, '--bg': '#fcfdfc', '--sidebar': '#f1f7f3', '--hover': '#e7f1ea', '--line': '#d8e7dd', '--line-soft': '#e9f2ec', '--ink': '#1b2a21', '--muted': '#587060', '--faint': '#7b9084', '--accent': '#3e7350', '--accent-hover': '#315e41', '--accent-contrast': '#ffffff', '--accent-soft': '#dcecdf', '--accent-text': '#28503a' },
  },
  {
    id: 'warm',
    name: '暖褐',
    swatch: ['#ffffff', '#efe2d1', '#8a6a48'],
    vars: { ...grays, '--bg': '#fdfcfa', '--sidebar': '#f8f4ef', '--hover': '#f2ebe2', '--line': '#e8dfd2', '--line-soft': '#f3ece3', '--ink': '#2e2820', '--muted': '#75685a', '--faint': '#8f8270', '--accent': '#8a6a48', '--accent-hover': '#705538', '--accent-contrast': '#ffffff', '--accent-soft': '#efe2d1', '--accent-text': '#5f4730' },
  },
  {
    id: 'rose',
    name: '玫瑰',
    swatch: ['#ffffff', '#f7dfe7', '#a8495f'],
    vars: { ...grays, '--bg': '#fefcfd', '--sidebar': '#faf3f5', '--hover': '#f7e9ee', '--line': '#f0dde4', '--line-soft': '#f8eef2', '--ink': '#33222a', '--muted': '#825a67', '--faint': '#9a7b85', '--accent': '#a8495f', '--accent-hover': '#8c3a4e', '--accent-contrast': '#ffffff', '--accent-soft': '#f7dfe7', '--accent-text': '#85384a' },
  },
  {
    id: 'violet',
    name: '紫罗兰',
    swatch: ['#ffffff', '#e6e1f6', '#5b4a99'],
    vars: { ...grays, '--bg': '#fdfcfe', '--sidebar': '#f5f3fa', '--hover': '#eeebf7', '--line': '#e2ddf0', '--line-soft': '#f0edf8', '--ink': '#241f36', '--muted': '#6a6380', '--faint': '#87809c', '--accent': '#5b4a99', '--accent-hover': '#4a3b80', '--accent-contrast': '#ffffff', '--accent-soft': '#e6e1f6', '--accent-text': '#473a7c' },
  },
  {
    id: 'amber',
    name: '琥珀',
    swatch: ['#ffffff', '#f8ebd0', '#8f6518'],
    vars: { ...grays, '--bg': '#fefdfa', '--sidebar': '#faf6ee', '--hover': '#f6efdf', '--line': '#eee3cb', '--line-soft': '#f7f1e4', '--ink': '#312817', '--muted': '#7a6a45', '--faint': '#92846a', '--accent': '#8f6518', '--accent-hover': '#76530f', '--accent-contrast': '#ffffff', '--accent-soft': '#f8ebd0', '--accent-text': '#7c5916' },
  },
  {
    id: 'slate',
    name: '石墨',
    swatch: ['#ffffff', '#e2e6ec', '#40506a'],
    vars: { ...grays, '--bg': '#fdfefe', '--sidebar': '#f3f5f8', '--hover': '#ebeff4', '--line': '#dee3ea', '--line-soft': '#edf0f4', '--ink': '#1d2532', '--muted': '#5a6577', '--faint': '#7c8694', '--accent': '#40506a', '--accent-hover': '#334054', '--accent-contrast': '#ffffff', '--accent-soft': '#e2e6ec', '--accent-text': '#36445a' },
  },
  {
    id: 'ink',
    name: '深色',
    swatch: ['#1e1e20', '#2a2a2e', '#e8e8ea'],
    vars: { '--bg': '#1a1a1c', '--surface': '#222225', '--sidebar': '#202023', '--hover': '#2c2c31', '--line': '#34343a', '--line-soft': '#2a2a30', '--ink': '#e6e6e9', '--muted': '#9a9aa2', '--faint': '#6b6b74', '--accent': '#d4d4d8', '--accent-contrast': '#1a1a1c', '--accent-hover': '#f0f0f4', '--accent-soft': '#313137', '--accent-text': '#d8d8dd', '--danger': '#e07a70' },
  },
];

export const defaultThemeId = 'mono';

/** 常用强调色，自定义时的快捷选项 */

/** 解析偏好：按 themeId 找预设主题 */
export function resolveTheme(pref: { themeId?: string } | null | undefined): Theme {
  return themes.find((t) => t.id === pref?.themeId) ?? themes[0];
}

/** 把主题写入 :root 的内联样式，切换即时生效，无需重新加载。兼容 theme 对象与 themeId 字符串。 */
export function applyTheme(input: Theme | string) {
  const theme = typeof input === 'string' ? resolveTheme({ themeId: input }) : input;
  if (!theme || !theme.vars) return;
  const root = document.documentElement;
  for (const [key, value] of Object.entries(theme.vars)) {
    root.style.setProperty(key, value);
    // The mono palette uses each component's original gray as the CSS fallback.
    // Optional themes override those colors without flattening the mono palette.
    const override = `--theme-${key.slice(2)}`;
    if (theme.id === 'mono') root.style.removeProperty(override);
    else root.style.setProperty(override, value);
  }
  root.dataset.theme = theme.id;
  root.style.colorScheme = theme.id === 'ink' ? 'dark' : 'light';
}
