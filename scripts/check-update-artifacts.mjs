import { access, readFile } from 'node:fs/promises';

const { version } = JSON.parse(await readFile('package.json', 'utf8'));
const installer = `A.Setup.${version}.exe`;
const escaped = version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const metadata = await readFile('release/latest.yml', 'utf8');
if (!new RegExp(`^version:\\s*['"]?${escaped}['"]?\\s*$`, 'm').test(metadata)) {
  throw new Error(`release/latest.yml 的 version 不是 ${version}`);
}
if (!new RegExp(`^path:\\s*['"]?${installer.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['"]?\\s*$`, 'm').test(metadata)) {
  throw new Error(`release/latest.yml 的 path 不是 ${installer}，更新下载会与实际 GitHub 资产不一致`);
}
await access(`release/${installer}`);
await access(`release/${installer}.blockmap`);
const updateConfig = await readFile('release/win-unpacked/resources/app-update.yml', 'utf8');
for (const expected of ['provider: github', 'owner: Arnold5893', 'repo: A']) {
  if (!updateConfig.includes(expected)) throw new Error(`app-update.yml 缺少 ${expected}`);
}
console.log(`Windows 更新元数据校验通过：${installer}`);
