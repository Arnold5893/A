import { readFile, writeFile } from 'node:fs/promises';

// 发布版本只有一个来源；electron-builder 读 apps/desktop/package.json，
// 发布包、更新源和服务端版本检查必须读取同一个语义版本。
const files = ['package.json', 'apps/desktop/package.json', 'apps/api/package.json'];
const semverPattern = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

function normalize(value) {
  const version = String(value ?? '').trim().replace(/^v/i, '');
  if (!semverPattern.test(version)) throw new Error(`版本号必须是合法语义版本：${value}`);
  return version;
}

async function readVersions() {
  return Promise.all(files.map(async file => {
    const text = await readFile(file, 'utf8');
    const match = text.match(/"version"\s*:\s*"([^"]+)"/);
    if (!match) throw new Error(`${file} 缺少 version 字段`);
    return { file, text, version: match[1] };
  }));
}

async function showVersion() {
  const [{ version }] = await readVersions();
  console.log(version);
}

async function checkVersion(expected) {
  const rows = await readVersions();
  const versions = new Set(rows.map(row => row.version));
  if (versions.size !== 1) {
    throw new Error(`发布版本不一致：${rows.map(row => `${row.file}=${row.version}`).join('，')}`);
  }
  const version = rows[0].version;
  if (expected && version !== normalize(expected)) {
    throw new Error(`版本号不匹配：文件为 ${version}，期望 ${normalize(expected)}`);
  }
  console.log(`版本一致：${version}`);
}

async function setVersion(value) {
  const version = normalize(value);
  for (const file of files) {
    const text = await readFile(file, 'utf8');
    const pattern = /("version"\s*:\s*")[^"]+(")/;
    if (!pattern.test(text)) throw new Error(`${file} 缺少 version 字段`);
    await writeFile(file, text.replace(pattern, `$1${version}$2`));
  }
  console.log(`发布版本已同步为 ${version}`);
}

try {
  const [command, value] = process.argv.slice(2);
  if (command === 'set') await setVersion(value);
  else if (command === 'check') await checkVersion(value);
  else if (!command) await showVersion();
  else throw new Error('用法：node scripts/version.mjs [set <version> | check [version]]');
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
