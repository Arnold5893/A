import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

/**
 * 以 pnpm 执行子命令，兼容 npm_execpath 的各种形态。
 *
 * pnpm 10.33+ 的 npm_execpath 可能指向 pnpm.exe / pnpm.ps1 / pnpm.cmd，
 * 这些都不能用 node 去执行；老版本则是 pnpm.cjs / pnpm.js，可直接由 node 运行。
 */
export function resolvePnpm(raw) {
  if (/\.c?js$/i.test(raw)) return { cmd: process.execPath, prefix: [raw] };
  if (/\.(exe|cmd|bat)$/i.test(raw)) return { cmd: raw, prefix: [] };
  // 包装脚本（如 pnpm.ps1）：优先使用同目录的 pnpm.exe
  const native = join(dirname(raw), 'node_modules', 'pnpm', 'pnpm.exe');
  if (existsSync(native)) return { cmd: native, prefix: [] };
  return { cmd: raw, prefix: [] };
}

export function runPnpm(raw, args) {
  const { cmd, prefix } = resolvePnpm(raw);
  return spawn(cmd, [...prefix, ...args], {
    stdio: 'inherit',
    windowsHide: true,
    shell: /\.(cmd|bat)$/i.test(cmd),
  });
}
