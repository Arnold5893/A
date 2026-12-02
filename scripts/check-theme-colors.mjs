/**
 * 主题守卫：禁止在渲染层 CSS 里写死浅色背景。
 *
 * 背景一律走主题变量（--bg / --surface / --hover / --line-soft / --accent-soft），
 * 否则深色主题下会出现成片白块；更糟的是文字色走 --ink（深色主题下是浅色），
 * 于是变成「浅字压浅底」，完全看不清。
 *
 * 退出码：0 通过，1 有违规。
 */
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

const dir = resolve('apps/desktop/src/renderer');
const files = readdirSync(dir).filter((name) => name.endsWith('.css')).sort();

// 浅色字面量：#fff / #ffffff / #f0xxxx / #e0xxxx / white / rgb(255,...)
const LIGHT = /^(#(?:fff|ffffff|f[0-9a-f]{2,5}|e[0-9a-f]{2,5})\b|white\b|rgba?\(\s*255)/i;

// 有意保留的品牌色：深色主题下同样是深底浅字，不存在漏白问题
const ALLOW = ['.fc-day-today .fc-daygrid-day-number'];

const violations = [];
for (const file of files) {
  const css = readFileSync(resolve(dir, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const rule of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = rule[1].trim().replace(/\s+/g, ' ');
    if (selector.startsWith('@')) continue;
    if (ALLOW.some((allowed) => selector.includes(allowed))) continue;
    for (const decl of rule[2].matchAll(/(?:background|background-color)\s*:\s*([^;]+)/g)) {
      const value = decl[1].trim();
      if (LIGHT.test(value)) violations.push({ file, selector, value });
    }
  }
}

// 组件内联样式同样会漏白，单独扫一遍 .tsx
for (const file of readdirSync(dir, { recursive: true })) {
  if (!file.endsWith('.tsx')) continue;
  const source = readFileSync(resolve(dir, file), 'utf8');
  source.split('\n').forEach((line, index) => {
    const hit = line.match(/(?:background|backgroundColor)\s*:\s*['"`]([^'"`]+)['"`]/);
    if (!hit) return;
    if (LIGHT.test(hit[1].trim())) {
      violations.push({ file, selector: `第 ${index + 1} 行（内联样式）`, value: hit[1] });
    }
  });
}

if (violations.length) {
  console.error(`[主题] 发现 ${violations.length} 处写死的浅色背景，深色主题下会变成白块：\n`);
  for (const item of violations) {
    console.error(`  ${item.file}`);
    console.error(`    ${item.selector}`);
    console.error(`      background: ${item.value}\n`);
  }
  console.error('请改用主题变量：--bg / --surface / --hover / --line-soft / --accent-soft');
  process.exit(1);
}

console.log(`[主题] 通过：${files.length} 个样式文件均未写死浅色背景`);
