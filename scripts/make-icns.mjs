/**
 * 从 PNG 生成 macOS 的 .icns（ICNS 容器）。
 *
 * ICNS 结构：'icns' + uint32 总长度 + 若干个 (type + uint32 长度 + PNG 数据)。
 * 16/32 bit 图标使用 png 编码，类型码见 ICNS 规范：
 *   icp4=16, icp5=32, icp6=64, ic07=128, ic08=256, ic09=512, ic10=1024
 */
import { readFile, writeFile } from 'node:fs/promises';

const MAP = [
  ['ic11', 'icon_16@2x.png'],  // 32
  ['icp4', 'icon_16.png'],     // 16
  ['icp5', 'icon_32.png'],     // 32
  ['icp6', 'icon_64.png'],     // 64
  ['ic07', 'icon_128.png'],    // 128
  ['ic12', 'icon_32@2x.png'],  // 64
  ['ic08', 'icon_256.png'],    // 256
  ['ic13', 'icon_128@2x.png'], // 256
  ['ic09', 'icon_512.png'],    // 512
  ['ic14', 'icon_256@2x.png'], // 512
  ['ic10', 'icon_512@2x.png'], // 1024
];

const dir = process.argv[2] ?? 'apps/desktop/resources/_icns_tmp';
const out = process.argv[3] ?? 'apps/desktop/resources/icon.icns';

const chunks = [];
for (const [type, file] of MAP) {
  const data = await readFile(`${dir}/${file}`);
  const header = Buffer.alloc(8);
  header.write(type, 0, 'ascii');
  header.writeUInt32BE(data.length + 8, 4);
  chunks.push(header, data);
}

const body = Buffer.concat(chunks);
const fileHeader = Buffer.alloc(8);
fileHeader.write('icns', 0, 'ascii');
fileHeader.writeUInt32BE(body.length + 8, 4);

await writeFile(out, Buffer.concat([fileHeader, body]));
console.log(`icon.icns 已生成：${body.length + 8} bytes，${MAP.length} 个尺寸`);
