import { access, mkdir, readFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { spawnSync } from 'node:child_process';

const { version } = JSON.parse(await readFile('package.json', 'utf8'));
const target = `release/A-api-${version}.tar.gz`;
const entries = [
  '.dockerignore',
  '.env.example',
  '.npmrc',
  'Dockerfile',
  'LICENSE',
  'compose.yaml',
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'tsconfig.json',
  'apps/api/package.json',
  'apps/api/prisma.config.ts',
  'apps/api/prisma',
  'apps/api/src',
  'apps/api/tsconfig.build.json',
  'apps/desktop/package.json',
  'packages',
];
await mkdir('release', { recursive: true });
for (const entry of entries) await access(entry, constants.F_OK);
const tar = process.platform === 'win32' ? 'tar.exe' : 'tar';
const result = spawnSync(tar, ['-czf', target, '--exclude', 'apps/api/src/generated', ...entries], { stdio: 'inherit' });
if (result.error) throw result.error;
if (result.status !== 0) throw new Error(`服务端归档生成失败，tar 退出码 ${result.status}`);
await access(target, constants.F_OK);
console.log(`服务端发布包：${target}`);
