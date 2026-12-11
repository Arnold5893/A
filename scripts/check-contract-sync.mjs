/**
 * 契约一致性检查：packages/contracts/operations 与 apps/api/src/routes 必须一一对应。
 *
 * 动机：operations 表同时驱动前端的 URL 拼装和后端的路由注册。
 * 一旦 path 或参数名不一致，只有运行时才会暴露（例如前端传 :id 后端读 :taskId）。
 *
 * 退出码：0 一致，1 发现不一致。
 */
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const contractsFile = resolve(root, 'packages/contracts/index.ts');
const routesFile = resolve(root, 'apps/api/src/routes/business.ts');

const contracts = readFileSync(contractsFile, 'utf8');
const routes = readFileSync(routesFile, 'utf8');

const operations = [...contracts.matchAll(/(\w+):\s*\['(GET|POST|PUT|PATCH|DELETE)'\s*,\s*'([^']+)'\]/g)]
  .map((m) => ({ name: m[1], method: m[2], path: m[3] }));

const registered = [...routes.matchAll(/route\('(GET|POST|PUT|PATCH|DELETE)'\s*,\s*'([^']+)'/g)]
  .map((m) => ({ method: m[1], path: m[2] }));

const key = (method, path) => `${method} ${path}`;
const routeSet = new Set(registered.map((r) => key(r.method, r.path)));
const opSet = new Set(operations.map((o) => key(o.method, o.path)));

const problems = [];

// 1. operations 有、routes 没有
for (const op of operations) {
  if (!routeSet.has(key(op.method, op.path))) {
    problems.push({
      kind: 'MISSING_ROUTE',
      message: `operation "${op.name}" 指向 ${op.method} ${op.path}，但 routes/index.ts 未注册该路径`,
    });
  }
}

// 2. routes 有、operations 没有（前端无法调用）
for (const r of registered) {
  if (!opSet.has(key(r.method, r.path))) {
    problems.push({
      kind: 'ORPHAN_ROUTE',
      message: `routes/index.ts 注册了 ${r.method} ${r.path}，但 contracts 中没有对应 operation`,
    });
  }
}

// 3. 同名路径不同参数名（例如 :id vs :taskId）
const paramNames = (p) => [...p.matchAll(/:(\w+)/g)].map((m) => m[1]).sort().join(',');
const byShape = new Map();
for (const op of operations) {
  const shape = key(op.method, op.path.replace(/:\w+/g, ':'));
  if (!byShape.has(shape)) byShape.set(shape, []);
  byShape.get(shape).push({ where: 'contracts', ...op });
}
for (const r of registered) {
  const shape = key(r.method, r.path.replace(/:\w+/g, ':'));
  if (!byShape.has(shape)) byShape.set(shape, []);
  byShape.get(shape).push({ where: 'routes', ...r });
}
for (const [, group] of byShape) {
  const names = new Set(group.map((g) => paramNames(g.path)));
  if (names.size > 1) {
    problems.push({
      kind: 'PARAM_MISMATCH',
      message: `${group.map((g) => `${g.where}: ${g.method} ${g.path}`).join('  VS  ')} —— 参数名不一致`,
    });
  }
}

if (problems.length) {
  console.error(`契约一致性检查失败：发现 ${problems.length} 个问题\n`);
  for (const p of problems) console.error(`  [${p.kind}] ${p.message}`);
  process.exit(1);
}

console.log(`契约一致性检查通过：${operations.length} 个 operations 与 ${registered.length} 个路由一一对应。`);
