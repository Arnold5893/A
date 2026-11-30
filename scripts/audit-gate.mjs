/**
 * 依赖漏洞审计门禁。
 *
 * `pnpm audit` 只看依赖树，不区分「这个包在运行时到底会不会被加载」。
 * 本脚本在 audit 结果上叠加一份显式白名单，只放行经过人工评估、
 * 且已确认不可达的问题；白名单之外的高危仍然阻断 CI。
 *
 * 每次白名单新增条目都必须记录：GHSA / 影响路径 / 为什么不可达 / 复查条件。
 *
 * 退出码：0 通过，1 存在未豁免的 high/critical。
 */
import { spawnSync } from 'node:child_process';

/**
 * 白名单：key 为小写 GHSA 编号。
 * 只允许列出 high/critical 且经评估不可达的条目。
 */
const ALLOWLIST = {
  'ghsa-7589-6fvf-x4pw': {
    package: 'effect',
    title: 'ReDoS in Schema.TemplateLiteral compiled regex',
    advisory: 'https://github.com/advisories/GHSA-7589-6fvf-x4pw',
    // 依赖路径：prisma(devDependency) > @prisma/config > effect
    why: [
      'effect 只被 @prisma/config 使用，而 @prisma/config 只被 prisma CLI（devDependency）加载。',
      '运行时链路 @prisma/client 的源码里不 import @prisma/config，API 进程不会加载 effect。',
      'electron-builder.yml 的 files 排除了 node_modules/**，桌面安装包不含 effect。',
      '唯一理论触发面是「向本地 Prisma CLI 投喂恶意 schema」，属于开发者本机自伤，不构成远程攻击面。',
    ],
    reviewWhen: [
      'prisma 升级到 >= 7.11 稳定版（effect@3.22.1）或 8.x（移除 @prisma/config）时删除本条。',
      '若有代码直接 import effect 或 @prisma/config 到运行时路径，立即删除本条。',
    ],
  },
};

const BLOCKING = new Set(['high', 'critical']);

// 直接执行 pnpm 的 .cmd 包装需要 shell，这会触发 DEP0190（参数拼接不安全）。
// 改为显式通过 cmd.exe /c 调用，参数作为独立数组传递。
const isWin = process.platform === 'win32';
const result = spawnSync(
  isWin ? (process.env.ComSpec ?? 'cmd.exe') : 'pnpm',
  isWin ? ['/d', '/s', '/c', 'pnpm', 'audit', '--json'] : ['audit', '--json'],
  { encoding: 'utf8', env: process.env, windowsHide: true },
);

if (result.error) {
  console.error('[FATAL] 无法执行 pnpm audit:', result.error.message);
  process.exit(1);
}

let report;
try {
  report = JSON.parse(result.stdout || '{}');
} catch {
  console.error('[FATAL] pnpm audit 输出不是合法 JSON');
  console.error((result.stdout ?? '').slice(0, 2000));
  process.exit(1);
}

/**
 * pnpm audit --json（npm v6 兼容格式）：
 * {
 *   advisories: {
 *     "<npm id>": {
 *       github_advisory_id: "GHSA-....",
 *       module_name: "effect",
 *       severity: "high",
 *       title: "...",
 *       findings: [{ version, paths: ["...>...>effect"] }]
 *     }
 *   }
 * }
 */
const advisories = report.advisories ?? {};
const entries = Object.entries(advisories).map(([id, a]) => ({
  npmId: id,
  ghsa: (a.github_advisory_id ?? '').trim(),
  pkg: a.module_name ?? '?',
  severity: String(a.severity ?? 'unknown').toLowerCase(),
  title: a.title ?? '',
  paths: (a.findings ?? []).flatMap((f) => f.paths ?? []),
}));

const blockers = [];
const waived = [];

for (const entry of entries) {
  if (!BLOCKING.has(entry.severity)) continue;

  const key = entry.ghsa.toLowerCase();
  const allow = key ? ALLOWLIST[key] : undefined;
  if (allow) waived.push({ ...entry, allow });
  else blockers.push(entry);
}

for (const w of waived) {
  console.log(`[已豁免] ${w.ghsa}  ${w.pkg}  (${w.severity})`);
  console.log(`         标题: ${w.allow.title}`);
  console.log(`         路径: ${w.paths.join(', ') || '(未报告)'}`);
  console.log(`         理由: ${w.allow.why.join(' ')}`);
  console.log('');
}

if (blockers.length) {
  console.error(`依赖审计未通过：发现 ${blockers.length} 个未豁免的高危/严重漏洞\n`);
  for (const b of blockers) {
    console.error(`  [${b.severity}] ${b.ghsa || `npm#${b.npmId}`}  ${b.pkg}`);
    if (b.title) console.error(`         ${b.title}`);
    if (b.paths.length) console.error(`         路径: ${b.paths.join(', ')}`);
    if (b.ghsa) console.error(`         详情: https://github.com/advisories/${b.ghsa}`);
  }
  console.error('\n处理方式：升级依赖，或在 scripts/audit-gate.mjs 的白名单里注明豁免理由。');
  process.exit(1);
}

const counts = report.metadata?.vulnerabilities ?? {};
const summary = Object.entries(counts)
  .filter(([, n]) => n > 0)
  .map(([k, n]) => `${k}=${n}`)
  .join(' ');

console.log(`依赖审计通过：无未豁免的高危漏洞（已豁免 ${waived.length} 条）。`);
if (summary) console.log(`全量统计（含不阻塞的等级）：${summary}`);
