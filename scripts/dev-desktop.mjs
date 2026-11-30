import { spawn } from 'node:child_process';
import 'dotenv/config';
import { setTimeout as delay } from 'node:timers/promises';
import { localServices, stopChild } from './local-services.mjs';
const pnpm=process.env.npm_execpath;
if(!pnpm)throw new Error('请使用 pnpm dev:desktop 启动');
const run=args=>spawn(process.execPath,[pnpm,...args],{stdio:'inherit',windowsHide:true});
let prepared=false,desktop=null,stopping=false;
const databaseUrl=process.env.DATABASE_URL||'postgresql://daylight:daylight_local@localhost:5432/daylight';
const prepareDatabase=async()=>{
 if(prepared)return;
 for(const script of ['db:generate','db:migrate'])await new Promise((resolve,reject)=>{const child=run([script]);child.once('error',reject);child.once('exit',code=>code===0?resolve():reject(new Error(script+' 失败，请检查上方日志')));});
 prepared=true;
};
const services=localServices({databaseUrl,prepare:prepareDatabase});
async function stop(code=0){if(stopping)return;stopping=true;await stopChild(desktop);await services.stop();process.exit(code);}
process.on('SIGINT',()=>void stop());process.on('SIGTERM',()=>void stop());
try{
 await services.ensure();
 if(['localhost','127.0.0.1','[::1]'].includes(new URL(databaseUrl).hostname)){await prepareDatabase();for(let i=0;i<10&&!await services.ready();i++)await delay(200);await services.ensure();}
 services.startMonitoring();
 console.log('A：本地服务已就绪，正在打开工作区…');
 desktop=run(['dev:desktop:ui']);desktop.once('error',error=>{console.error('A 启动失败：',error.message);void stop(1);});desktop.once('exit',code=>void stop(code??0));
}catch(error){console.error('A 启动失败：',error.message);await stop(1);}
