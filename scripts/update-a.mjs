/**
 * A 更新器（模型 B：跟随 origin/main 的源码更新）。
 * 用法：node scripts/update-a.mjs [--check]
 *   --check  只检查是否有新提交，不修改任何文件
 *
 * 流程：停应用 → 备份本地库 → git merge origin/main → 依赖/客户端生成 → 启动应用。
 * 任一步失败：代码回滚到更新前提交，数据库保持备份，应用按旧版本启动。
 */
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync, backup } from 'node:sqlite';

const repo = 'L:\\gitpro\\A';
const nodeDir = 'C:\\Users\\hasee\\AppData\\Roaming\\fnm\\node-versions\\v24.22.3\\installation';
const appData = join(process.env.APPDATA ?? join(homedir(), 'AppData', 'Roaming'), 'A');
const logFile = join(tmpdir(), 'a-update.log');
const checkOnly = process.argv.includes('--check');

const log = message => {
  const line = `[${new Date().toISOString()}] ${message}`;
  console.log(line);
  try { writeFileSync(logFile, line + '\n', { flag: 'a' }); } catch { /* ignore */ }
};
const git = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim();
const pnpm = args => execFileSync('cmd.exe', ['/c', 'pnpm', ...args], {
  cwd: repo,
  encoding: 'utf8',
  env: { ...process.env, PATH: nodeDir + ';' + (process.env.PATH ?? '') }
});

function stopApp() {
  if (process.platform !== 'win32') return;
  try {
    const pattern = repo.replace(/'/g, "''") + '*';
    execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      `Get-Process electron -ErrorAction SilentlyContinue | Where-Object { $_.Path -like '${pattern}' } | Stop-Process -Force`
    ], { stdio: 'ignore' });
  } catch { /* not running */ }
}

function startApp() {
  spawn('cmd.exe', ['/c', join(repo, 'scripts', 'start-a.cmd')], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
}

/** 当前实际打开的本地空间（恢复到新空间后 active-space.json 会指向 local/spaces/<uuid>）。 */
function activeWorkspace() {
  try {
    const pointer = JSON.parse(readFileSync(join(appData, 'local', 'active-space.json'), 'utf8'));
    if (pointer?.directory) return join(String(pointer.directory), 'workspace.sqlite');
  } catch { /* 首次启动还没有指针文件 */ }
  return join(appData, 'local', 'space', 'workspace.sqlite');
}

async function backupWorkspace() {
  const source = activeWorkspace();
  if (!existsSync(source)) return null;
  const dir = join(dirname(source), 'backups');
  mkdirSync(dir, { recursive: true });
  // 文件名符合 workspace.ts 的 A-YYYY-* 轮转规则；用 SQLite 在线备份，包含 WAL 中已提交的事务。
  const target = join(dir, `A-${new Date().toISOString().replace(/[:.]/g, '-')}-preupdate.sqlite`);
  const db = new DatabaseSync(source);
  try { await backup(db, target); } finally { db.close(); }
  return target;
}

try {
  log('检查更新…');
  git('fetch', 'origin', 'main', '--prune');
  const head = git('rev-parse', 'HEAD');
  const remote = git('rev-parse', 'origin/main');
  let upToDate = false;
  try { git('merge-base', '--is-ancestor', 'origin/main', 'HEAD'); upToDate = true; } catch { upToDate = false; }
  if (upToDate) { log(`已是最新（${head.slice(0, 7)}）`); process.exit(0); }
  const incoming = git('log', '--oneline', `${head}..origin/main`);
  log(`发现新提交：\n${incoming}`);
  if (checkOnly) process.exit(0);

  const dirty = git('status', '--porcelain', '--untracked-files=no');
  if (dirty) { log('工作区有未提交改动，已停止更新。请先提交或暂存。'); process.exit(2); }

  log('停止应用…');
  stopApp();
  const dbBackup = await backupWorkspace();
  if (dbBackup) log(`本地库已备份：${dbBackup}`);

  log('合并 origin/main…');
  try {
    git('merge', '--no-edit', 'origin/main');
  } catch (error) {
    log('合并冲突，已中止：\n' + String(error.stdout || error.message).slice(0, 2000));
    try { git('merge', '--abort'); } catch { /* nothing to abort */ }
    log('代码未改动，应用保持原版本。');
    startApp();
    process.exit(3);
  }

  try {
    log('安装依赖…');
    pnpm(['install', '--prefer-offline']);
    log('生成客户端…');
    pnpm(['db:generate']);
  } catch (error) {
    log('依赖或生成失败，回滚代码：' + String(error.message).slice(0, 500));
    git('reset', '--hard', head);
    startApp();
    process.exit(4);
  }

  log('启动应用…');
  startApp();
  log('更新完成。');
} catch (error) {
  log('更新失败：' + String(error.message ?? error).slice(0, 1000));
  process.exit(1);
}
