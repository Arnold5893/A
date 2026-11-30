import { readdir, readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { zipSync } from 'fflate';
const { version }=JSON.parse(await readFile('package.json','utf8'));
const ignored=new Set(['node_modules','out','generated','.git','.local','.cache','release','dist','test-results','playwright-report','coverage']);
const files={};
async function collect(dir){for(const entry of await readdir(dir,{withFileTypes:true})){if(ignored.has(entry.name))continue;const path=join(dir,entry.name);if(entry.isDirectory())await collect(path);else if(entry.isFile()&&!entry.name.endsWith('.log'))files[path.replaceAll('\\','/')]=new Uint8Array(await readFile(path));}}
for(const dir of ['apps','packages','tests','docs','scripts'])await collect(dir);
for(const entry of await readdir('.',{withFileTypes:true})){if(!entry.isFile()||entry.name==='.env'||entry.name.endsWith('.log'))continue;if(/\.(md|html|json|yaml|yml|ts|js)$/.test(entry.name)||['LICENSE','Dockerfile','.gitignore','.dockerignore','.npmrc','.env.example'].includes(entry.name))files[entry.name]=new Uint8Array(await readFile(entry.name));}
await mkdir('release',{recursive:true});await writeFile(`release/A-${version}-source.zip`,zipSync(files,{level:6}));
console.log(`Source archive: ${Object.keys(files).length} files; no credentials, dependencies or runtime data`);
