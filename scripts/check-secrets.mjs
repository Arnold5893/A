/**
 * 轻量敏感信息扫描（本地兜底）。
 *
 * CI 使用 gitleaks 官方 action 做完整扫描；此脚本用于本地 pre-check，
 * 覆盖本项目最容易出问题的三类：真实密钥、非本机数据库口令、被跟踪的 .env。
 *
 * 退出码：0 干净，1 发现疑似泄露。
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const RULES = [
  {
    name: 'BETTER_AUTH_SECRET 被硬编码',
    // 真实密钥形如 BETTER_AUTH_SECRET=<40+ 位随机>；
    // 排除显式标注的测试/示例值，避免误报。
    test: (text) =>
      [...text.matchAll(/BETTER_AUTH_SECRET\s*=\s*['"]?([A-Za-z0-9+/_-]{32,})/g)].some((m) => {
        const value = m[1].toLowerCase();
        return !/(test|example|sample|dummy|fake|placeholder|change|replace|secret-at-least)/.test(value);
      }),
  },
  {
    name: '非本机数据库连接串含口令',
    test: (text) =>
      /postgres(ql)?:\/\/[^/\s:@]+:[^@\s]+@(?!localhost|127\.0\.0\.1|\[::1\]|db[:\s])[^\s'"]+/.test(text),
  },
  {
    name: '疑似私钥',
    test: (text) => /-----BEGIN (RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----/.test(text),
  },
  {
    name: 'AWS Access Key',
    test: (text) => /AKIA[0-9A-Z]{16}/.test(text),
  },
];

const tracked = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' })
  .split(/\r?\n/)
  .filter(Boolean);

const problems = [];

// 1. .env 类文件不应被跟踪
const mustNotTrack = ['.env', '.env.local', '.env.production', '.env.development'];
for (const file of tracked) {
  if (mustNotTrack.includes(file)) {
    problems.push(`${file} 被 git 跟踪（应加入 .gitignore）`);
  }
}

// 2. 扫描源码，包含本地新文件，避免未暂存实现漏检。
const files = [...new Set([...tracked, ...execFileSync('git', ['ls-files','--others','--exclude-standard'], {cwd:root,encoding:'utf8'}).split(/\r?\n/).filter(Boolean)])];
const SCANNABLE = /\.(ts|tsx|js|mjs|cjs|json|yml|yaml|md|sql|prisma)$/i;
const SKIP = /^(node_modules|\.git|\.local|\.cache|out|dist|release)\//;

for (const file of files) {
  if (!SCANNABLE.test(file) || SKIP.test(file)) continue;
  const abs = resolve(root, file);
  if (!existsSync(abs)) continue;
  const text = readFileSync(abs, 'utf8');
  for (const rule of RULES) {
    if (rule.test(text)) problems.push(`${file}: ${rule.name}`);
  }
}

if (problems.length) {
  console.error(`敏感信息扫描未通过：${problems.length} 处可疑内容\n`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}

console.log(`敏感信息扫描通过：检查了 ${files.length} 个文件（含未跟踪新文件）。`);
