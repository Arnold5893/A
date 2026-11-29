import { spawn } from 'node:child_process';
import { createConnection } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import 'dotenv/config';
const children=[];
const pnpm=process.env.npm_execpath;
if(!pnpm)throw new Error('请使用 pnpm dev:desktop 启动');
function run(script){const child=spawn(process.execPath,[pnpm,...script],{stdio:'inherit',windowsHide:true});children.push(child);return child;}
function portOpen(port){return new Promise(resolve=>{const socket=createConnection({host:'127.0.0.1',port});socket.setTimeout(500);socket.once('connect',()=>{socket.destroy();resolve(true)});socket.once('error',()=>resolve(false));socket.once('timeout',()=>{socket.destroy();resolve(false)});});}
async function healthy(){try{return (await fetch('http://localhost:3001/api/ready',{signal:AbortSignal.timeout(1500)})).ok}catch{return false}}
async function waitFor(check,child,label){for(let i=0;i<120;i++){if(await check())return;if(child.exitCode!==null)throw new Error(label+' 启动失败，请检查上方日志');await delay(500)}throw new Error(label+' 启动超时');}
function stop(){for(const child of children)if(child.exitCode===null)child.kill('SIGINT');}
process.on('SIGINT',()=>{stop();process.exit(0)});process.on('SIGTERM',()=>{stop();process.exit(0)});
try{
  if(!await healthy()){
    if(await portOpen(3001))throw new Error('3001 端口已占用，但 API 未就绪。请检查现有服务日志。');
    const database=new URL(process.env.DATABASE_URL||'postgresql://daylight:daylight_local@localhost:5432/daylight');
    if(!['localhost','127.0.0.1'].includes(database.hostname))throw new Error('远程数据库请先单独启动 API，然后重试。');
    if(!await portOpen(Number(database.port||5432))){
      console.log('A：正在启动本地数据库…');
      const db=run(['dev:db']);await waitFor(()=>portOpen(5432),db,'数据库');
    }
    const migration=run(['db:migrate']);
    await new Promise((resolve,reject)=>{migration.on('exit',code=>code===0?resolve():reject(new Error('数据库迁移失败')));migration.on('error',reject)});
    console.log('A：正在启动本地 API…');
    const api=run(['dev:api']);await waitFor(healthy,api,'API');
  }
  console.log('A：本地服务已就绪，正在打开工作区…');
  const desktop=run(['dev:desktop:ui']);
  desktop.on('exit',code=>{stop();process.exit(code??0)});
}catch(error){console.error('A 启动失败：',error.message);stop();process.exitCode=1}
