import { readdir, readFile, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
const rows=[];
const root='node_modules/.pnpm';
for(const entry of await readdir(root,{withFileTypes:true})){if(!entry.isDirectory()||entry.name==='node_modules')continue;const dir=join(root,entry.name,'node_modules');let children;try{children=await readdir(dir,{withFileTypes:true});}catch{continue;}for(const child of children){const paths=child.name.startsWith('@')?(await readdir(join(dir,child.name))).map(n=>join(dir,child.name,n)):[join(dir,child.name)];for(const p of paths)try{const pkg=JSON.parse(await readFile(join(p,'package.json'),'utf8'));const key=`${pkg.name}@${pkg.version}`;if(rows.some(r=>r.key===key))continue;let license='';for(const name of ['LICENSE','LICENSE.md','LICENSE.txt','license','license.md','LICENCE'])try{license=await readFile(join(p,name),'utf8');break;}catch{}rows.push({key,license:`${key}\nLicense: ${typeof pkg.license==='string'?pkg.license:JSON.stringify(pkg.license??'See package license')}\n${license}\n`});}catch{}}}
// 输出到 build/ 而不是 release/：release 是 electron-builder 的 output 目录，
// 打包时会被清理，若许可文件放在那里，extraFiles 会找不到。
await mkdir('build',{recursive:true});await writeFile('build/THIRD_PARTY_LICENSES.txt',rows.sort((a,b)=>a.key.localeCompare(b.key)).map(r=>r.license).join('\n'+'='.repeat(72)+'\n'));
