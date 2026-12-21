import { readdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
// 覆盖三平台产物：Windows .exe / macOS .dmg .zip / Linux .AppImage .deb / 源码包 / 服务端发布包
const patterns = [/\.exe$/i, /\.dmg$/i, /\.zip$/i, /\.AppImage$/i, /\.deb$/i, /\.tar\.gz$/i];
const files = (await readdir('release')).filter((n) => patterns.some((p) => p.test(n)));
const lines = await Promise.all(
  files.map(async (n) => `${createHash('sha256').update(await readFile(`release/${n}`)).digest('hex')}  ${n}`),
);
await writeFile('release/SHA256SUMS.txt', lines.join('\n') + '\n');
console.log(`SHA256SUMS.txt: ${files.length} 个文件`);
