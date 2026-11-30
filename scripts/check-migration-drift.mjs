/**
 * Prisma 迁移漂移检查：数据库实际结构必须与 schema.prisma 完全一致。
 *
 * 动机：改了 schema.prisma 却忘记 `prisma migrate dev`，本地类型检查照常通过，
 * 上线后 `migrate deploy` 也不会报错（它只认 migrations/），但代码读写的列在库里不存在。
 *
 * 判定策略（按可靠性排序，取第一个可用的）：
 *   1. --from-config-datasource：对比「已应用迁移的真实库」与 schema。
 *      要求调用前已执行 pnpm db:migrate，最贴近生产实际情况。
 *   2. --from-migrations + shadow 库：数据库不可用时的回退方案。
 *
 * 用 prisma 原生 --exit-code 判定（空 diff=0，有 diff=2），不解析输出文本，
 * 避免跨平台/版本格式差异造成误判。
 *
 * 退出码：0 无漂移，1 有漂移或执行失败。
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import 'dotenv/config';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const configPath = resolve(root, 'apps/api/prisma.config.ts');
const migrationsDir = resolve(root, 'apps/api/prisma/migrations');
const schemaPath = resolve(root, 'apps/api/prisma/schema.prisma');
const prismaCli = resolve(root, 'node_modules/prisma/build/index.js');

for (const [label, p] of [
  ['prisma config', configPath],
  ['migrations 目录', migrationsDir],
  ['schema.prisma', schemaPath],
  ['prisma CLI', prismaCli],
]) {
  if (!existsSync(p)) {
    console.error(`[FATAL] 找不到 ${label}：${p}`);
    process.exit(1);
  }
}

function runDiff(sourceArgs) {
  const args = [
    prismaCli,
    'migrate',
    'diff',
    '--config',
    configPath,
    ...sourceArgs,
    '--to-schema',
    schemaPath,
    '--script',
    '--exit-code',
  ];
  const r = spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8' });
  return { status: r.status, stdout: (r.stdout ?? '').trim(), stderr: (r.stderr ?? '').trim(), error: r.error };
}

const databaseUrl = process.env.DATABASE_URL;
let mode = null;
let result = null;

if (databaseUrl) {
  result = runDiff(['--from-config-datasource']);
  // status 0/2 表示 prisma 正常完成；其他值多半是数据库连不上，回退到 shadow
  if (result.status === 0 || result.status === 2) mode = 'database';
}

if (!mode) {
  if (!process.env.SHADOW_DATABASE_URL) {
    console.error('[FATAL] 既无法连接 DATABASE_URL，也未设置 SHADOW_DATABASE_URL。');
    console.error('        CI: 先执行 pnpm db:migrate；');
    console.error('        本地: 先启动数据库并执行 pnpm db:migrate，或 pnpm db:shadow 后重试。');
    if (result?.stderr) console.error('\n--- 数据库对比失败 ---\n' + result.stderr);
    process.exit(1);
  }
  result = runDiff(['--from-migrations', migrationsDir]);
  mode = 'migrations+shadow';
}

if (result.status === 0) {
  console.log(`迁移漂移检查通过（对比源：${mode}）。`);
  process.exit(0);
}

if (result.status === 2) {
  console.error(`迁移漂移检查失败（对比源：${mode}）：数据库结构与 schema.prisma 不一致。\n`);
  if (result.stdout) console.error(result.stdout);
  console.error('\n修复方式：执行 `pnpm exec prisma migrate dev --config apps/api/prisma.config.ts --name <描述>` 生成缺失的迁移。');
  process.exit(1);
}

console.error(`[FATAL] prisma migrate diff 执行失败 (exit ${result.status})`);
if (result.stdout) console.error('--- stdout ---\n' + result.stdout);
if (result.stderr) console.error('--- stderr ---\n' + result.stderr);
process.exit(1);
