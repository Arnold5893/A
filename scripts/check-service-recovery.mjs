import 'dotenv/config';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import pg from 'pg';
import { localServices, stopChild } from './local-services.mjs';
const port=3209,dbPort=5439;let api,database;
const databaseUrl=new URL(process.env.DATABASE_URL);databaseUrl.hostname='127.0.0.1';databaseUrl.port=String(dbPort);databaseUrl.pathname='/daylight_test';
const directory=resolve('.local/recovery-db-'+randomUUID());
const services=localServices({port,databaseUrl:databaseUrl.href,pollMs:200,launch:kind=>{
 const child=spawn(process.execPath,kind==='api'?['--import','tsx','apps/api/src/server.ts']:['scripts/local-db.mjs'],{env:{...process.env,PORT:String(port),DATABASE_URL:databaseUrl.href,A_LOCAL_DB_PORT:String(dbPort),A_LOCAL_DB_DIR:directory},windowsHide:true,stdio:kind==='database'?['ignore','ignore','ignore','ipc']:'ignore'});
 if(kind==='api')api=child;else database=child;return child;
}});
async function recovered(check){for(let i=0;i<70;i++){if(check()&&await services.ready())return;await delay(200);}throw new Error('Local services did not recover');}
try{
 await services.ensure();services.startMonitoring();const original=api.pid;
 await stopChild(api);await recovered(()=>api.pid!==original);
 console.log('PASS: API process exit recovered with real PostgreSQL readiness');
 const before=new pg.Client({connectionString:databaseUrl.href});await before.connect();await before.query('CREATE TABLE recovery_sentinel (value integer)');await before.query('INSERT INTO recovery_sentinel VALUES (42)');await before.end();
 const oldDatabase=database.pid;await stopChild(database);await recovered(()=>database.pid!==oldDatabase);
 const after=new pg.Client({connectionString:databaseUrl.href});await after.connect();const saved=await after.query('SELECT value FROM recovery_sentinel');await after.end();if(saved.rows[0]?.value!==42)throw new Error('Data did not survive database recovery');
 console.log('PASS: database stopped gracefully and restarted; real API reconnected without deleting data');
}finally{await services.stop();}
