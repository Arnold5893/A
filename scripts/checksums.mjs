import { readdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const files=(await readdir('release')).filter(n=>n.endsWith('.exe')||n.endsWith('-source.zip'));
await writeFile('release/SHA256SUMS.txt',(await Promise.all(files.map(async n=>`${createHash('sha256').update(await readFile(`release/${n}`)).digest('hex')}  ${n}`))).join('\n')+'\n');
