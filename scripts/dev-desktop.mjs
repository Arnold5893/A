import { spawn } from 'node:child_process';
import 'dotenv/config';
import { setTimeout as delay } from 'node:timers/promises';
import { localServices, stopChild, portOpen } from './local-services.mjs';
import { runPnpm } from './pnpm-run.mjs';
const pnpm=process.env.npm_execpath;
if(!pnpm)throw new Error('请使用 pnpm dev:desktop 启动');
const run=args=>runPnpm(pnpm,args);
let prepared=false,desktop=null,stopping=false;
const databaseUrl=process.env.DATABASE_URL||'postgresql://daylight:daylight_local@localhost:5432/daylight';
const prepareDatabase=async()=>{
 if(prepared)return;
 for(const script of ['db:migrate'])await new Promise((resolve,reject)=>{const child=run([script]);child.once('error',reject);child.once('exit',code=>code===0?resolve():reject(new Error(script+' 失败，请检查上方日志')));});
 prepared=true;
};
// 只拉起数据库，不启动 API：迁移必须跑在数据库就绪之后、API 启动之前。
async function ensureDatabaseOnly(){
 const dbPort=Number(new URL(databaseUrl).port||5432);
 if(await portOpen(dbPort))return;
 const db=run(['dev:db']);
 for(let i=0;i<120;i++){
  if(await portOpen(dbPort))return;
  if(db.exitCode!==null)throw new Error('数据库启动失败，请检查上方日志');
  await delay(500);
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
