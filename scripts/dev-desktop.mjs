import { spawn } from 'node:child_process';
import 'dotenv/config';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { Client } from 'pg';
import { localServices, stopChild, portOpen } from './local-services.mjs';
import { runPnpm } from './pnpm-run.mjs';
// 新克隆没有 .env（被 gitignore），API 会因缺少 BETTER_AUTH_SECRET 直接退出，
// 表现为「窗口打开后一片空白」。这里在启动前自检并补一个可用的密钥。
function ensureEnv() {
  const envPath = '.env';
  const examplePath = '.env.example';
  const secretOf = (text) => (text.match(/^BETTER_AUTH_SECRET=(.*)$/m)?.[1] ?? '').trim();
  const current = existsSync(envPath) ? readFileSync(envPath, 'utf8') : null;
  const secret = current ? secretOf(current) : '';
  if (current !== null && secret.length >= 32 && !secret.includes('replace-with')) return;
  const base = current ?? (existsSync(examplePath) ? readFileSync(examplePath, 'utf8') : '');
  const next = randomBytes(32).toString('hex');
  const text = /^BETTER_AUTH_SECRET=/m.test(base)
    ? base.replace(/^BETTER_AUTH_SECRET=.*$/m, `BETTER_AUTH_SECRET=${next}`)
    : `${base}${base.endsWith('\n') ? '' : '\n'}BETTER_AUTH_SECRET=${next}\n`;
  writeFileSync(envPath, text);
  console.log(`A：${current === null ? '已从 .env.example 创建 .env' : '已修复 .env 中的 BETTER_AUTH_SECRET'}`);
}
ensureEnv();
const pnpm=process.env.npm_execpath;
if(!pnpm)throw new Error('请使用 pnpm dev:desktop 启动');
const run=args=>runPnpm(pnpm,args);
let prepared=false,desktop=null,stopping=false;
const databaseUrl=process.env.DATABASE_URL||'postgresql://daylight:daylight_local@localhost:5432/daylight';
// 端口能连 ≠ 能查。PostgreSQL 在启动和崩溃恢复阶段就会监听端口，
// 此时直接跑迁移会报 "the database system is starting up"，
// 所以这里用一次真实查询来判断是否真的就绪。
const databaseReachable=async()=>{
 const client=new Client({connectionString:databaseUrl,connectionTimeoutMillis:1500});
 try{await client.connect();await client.query('SELECT 1');return true;}
 catch{return false;}
 finally{await client.end().catch(()=>{});}
};
const prepareDatabase=async()=>{
 if(prepared)return;
 for(const script of ['db:migrate'])await new Promise((resolve,reject)=>{const child=run([script]);child.once('error',reject);child.once('exit',code=>code===0?resolve():reject(new Error(script+' 失败，请检查上方日志')));});
 prepared=true;
};
// 只拉起数据库，不启动 API：迁移必须跑在数据库「可查询」之后、API 启动之前。
async function ensureDatabaseOnly(){
 const dbPort=Number(new URL(databaseUrl).port||5432);
 if(await databaseReachable())return;
 if(await portOpen(dbPort)){
  // 端口已打开但查询失败：多半正在启动或恢复，等它，绝不再起第二个实例
  console.log('A：数据库端口已打开，正在等待可查询…');
  for(let i=0;i<400;i++){if(await databaseReachable())return;await delay(300);}
  throw new Error('数据库端口已打开但无法查询，请检查 .local/postgres 日志');
 }
 const db=run(['dev:db']);
 for(let i=0;i<400;i++){
  if(await databaseReachable())return;
  if(db.exitCode!==null)throw new Error('数据库启动失败，请检查上方日志');
  await delay(300);
 }
 throw new Error('数据库启动超时');
}
const services=localServices({databaseUrl,prepare:prepareDatabase});
async function stop(code=0){if(stopping)return;stopping=true;await stopChild(desktop);await services.stop();process.exit(code);}
process.on('SIGINT',()=>void stop());process.on('SIGTERM',()=>void stop());
try{
 // 启动顺序：数据库 -> 迁移 -> API。
 // db:migrate 需要一个在线的数据库，因此必须先确保数据库就绪；
 // 不再执行 db:generate —— 它会重写 apps/api/src/generated，
 // 若此时 API 已在运行会被 tsx watch 侦测到并连锁重启。
 if(['localhost','127.0.0.1','[::1]'].includes(new URL(databaseUrl).hostname)){
  await ensureDatabaseOnly();
  await prepareDatabase();
 }
 await services.ensure();
 services.startMonitoring();
 console.log('A：本地服务已就绪，正在打开工作区…');
 desktop=run(['dev:desktop:ui']);desktop.once('error',error=>{console.error('A 启动失败：',error.message);void stop(1);});desktop.once('exit',code=>void stop(code??0));
}catch(error){console.error('A 启动失败：',error.message);await stop(1);}
