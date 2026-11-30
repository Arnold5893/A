import EmbeddedPostgres from 'embedded-postgres';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
const databaseDir=resolve(process.env.A_LOCAL_DB_DIR||'.local/postgres');
const port=Number(process.env.A_LOCAL_DB_PORT||5432);
const pg=new EmbeddedPostgres({databaseDir,user:'daylight',password:'daylight_local',port,persistent:true,autoRehydrateSymlinks:true});
if(!existsSync(resolve(databaseDir,'PG_VERSION')))await pg.initialise();
// postgres.exe 拒绝以管理员权限运行。UAC 关闭（EnableLUA=0）时所有进程都继承 High 完整性令牌，
// 此时改用 pg_ctl 启动；其余环境（含 CI 和普通开发机）保持原有行为。
const elevated=process.platform==='win32'&&(()=>{try{execFileSync('net',['session'],{stdio:'ignore',windowsHide:true});return true;}catch{return false;}})();
if(elevated){const bin=resolve('node_modules/.pnpm/@embedded-postgres+windows-x64@17.12.0-beta.19/node_modules/@embedded-postgres/windows-x64/native/bin');const logFile=resolve(`${databaseDir}.log`);const r=spawnSync(resolve(bin,'pg_ctl.exe'),['-D',databaseDir,'-l',logFile,'-o',`-p ${port}`,'start'],{stdio:'inherit',windowsHide:true});if(r.status!==0)throw new Error(`pg_ctl start 失败 (exit ${r.status})，日志见 ${logFile}`);}else{await pg.start();}
const client=pg.getPgClient();await client.connect();
const result=await client.query("SELECT 1 FROM pg_database WHERE datname = 'daylight'");if(!result.rowCount)await pg.createDatabase('daylight');
const test=await client.query("SELECT 1 FROM pg_database WHERE datname = 'daylight_test'");if(!test.rowCount)await pg.createDatabase('daylight_test');await client.end();
console.log(`PostgreSQL 17 ready on localhost:${port}; daylight + daylight_test`);
let stopping=false;const stop=async()=>{if(stopping)return;stopping=true;if(!elevated)await pg.stop();process.exit(0);};process.on('SIGINT',stop);process.on('SIGTERM',stop);process.on('message',message=>{if(message==='stop')void stop();});process.on('disconnect',()=>void stop());
setInterval(()=>{},60000);
