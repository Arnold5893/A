import { spawn } from 'node:child_process';
import { createConnection } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';

export async function portOpen(port){return new Promise(resolve=>{const socket=createConnection({host:'127.0.0.1',port});socket.setTimeout(500);const finish=value=>{socket.destroy();resolve(value);};socket.once('connect',()=>finish(true));socket.once('error',()=>finish(false));socket.once('timeout',()=>finish(false));});}
export async function stopChild(child){
 if(!child||child.exitCode!==null||child.signalCode!==null)return;
 const exited=new Promise(resolve=>child.once('exit',resolve));
 if(child.connected)child.send('stop');
 else if(process.platform==='win32')await new Promise(resolve=>{const killer=spawn('taskkill',['/PID',String(child.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'});killer.once('exit',resolve);killer.once('error',resolve);});
 else child.kill('SIGTERM');
 await Promise.race([exited,delay(8000,undefined,{ref:false})]);
}
export function localServices({port=3001,databaseUrl=process.env.DATABASE_URL,launch,prepare=async()=>{},log=console.log,pollMs=1500}={}){
 const database=new URL(databaseUrl);let apiChild=null,dbChild=null,timer=null,pending=null,stopping=false;
 const ready=async()=>{try{return(await fetch(`http://127.0.0.1:${port}/api/ready`,{signal:AbortSignal.timeout(1200)})).ok;}catch{return false;}};
 // 只监视后端源码目录：.local/postgres.log 等运行时文件持续写入，
 // 若监视整个项目会让 tsx watch 反复重启 API，导致就绪检测超时。
 const start=launch??(kind=>spawn(process.execPath,kind==='database'?['scripts/local-db.mjs']:['--import','tsx','--watch','--watch-path=apps/api/src','--watch-preserve-output','apps/api/src/server.ts'],{stdio:kind==='database'?['inherit','inherit','inherit','ipc']:'inherit',windowsHide:true,env:{...process.env,PORT:String(port)}}));
 const alive=child=>child&&child.exitCode===null&&child.signalCode===null;
 const waitFor=async(check,child,label)=>{for(let i=0;i<300&&!stopping;i++){if(await check())return;if(child&&!alive(child))throw new Error(`${label}进程已退出`);await delay(200);}throw new Error(`${label}未就绪，请检查本地服务日志`);};
 const ensure=()=>{
  if(pending)return pending;
  pending=(async()=>{
   if(stopping||await ready())return;
   if(!['localhost','127.0.0.1','[::1]'].includes(database.hostname))throw new Error('远程数据库请单独维护 API 服务');
   if(!await portOpen(Number(database.port||5432))){
    if(!launch&&Number(database.port||5432)!==5432)throw new Error('自定义数据库端口请先启动对应数据库');
    if(!alive(dbChild)){log('A：正在恢复本地数据库…');dbChild=start('database');dbChild.once('error',()=>{});}
    await waitFor(()=>portOpen(5432),dbChild,'数据库');
   }
   if(await ready())return;
   // A borrowed API may be reconnecting to PostgreSQL. Never kill another launcher's process.
   if(await portOpen(port)){
     // 端口已占用：可能是上一次启动残留的实例，或本进程刚重启中的实例。
     // 耐心等待它恢复，不要立刻判定失败。
     log(`A：${port} 端口已占用，等待服务就绪…`);
     for(let i=0;i<150&&!stopping;i++){if(await ready())return;await delay(200);}
     if(!alive(apiChild))throw new Error(`${port} 端口服务未就绪，请检查是否有残留进程`);
   }
   if(stopping)return;
   if(alive(apiChild))await stopChild(apiChild);
   await prepare();if(stopping)return;
   log('A：正在恢复本地 API…');apiChild=start('api');apiChild.once('error',()=>{});
   await waitFor(ready,apiChild,'API');log('A：本地服务已恢复');
  })().finally(()=>{pending=null;});return pending;
 };
 return {ensure,ready,startMonitoring(){if(!timer)timer=setInterval(()=>void ensure().catch(error=>log('A：'+error.message)),pollMs);},async stop(){stopping=true;if(timer)clearInterval(timer);await pending?.catch(()=>{});await stopChild(apiChild);await stopChild(dbChild);}};
}
