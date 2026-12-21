import {it,expect} from 'vitest';
import {mkdtemp,rm,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {LocalWorkspace} from '../../apps/desktop/src/main/local/workspace.js';
import {SCHEMA_VERSION} from '../../apps/desktop/src/main/local/migrations.js';
import {schemaSQL} from '../../apps/desktop/src/main/local/schema.js';

/** 去掉某张表的建表语句与它的索引，用来拼出旧版本或残缺的库。 */
function withoutTable(sql:string,table:string){
 return sql.replace(new RegExp(`CREATE TABLE "${table}" \\([\\s\\S]*?\\n\\);\\n*`,''),'')
  .replace(new RegExp(`CREATE (UNIQUE )?INDEX "[^"]+" ON "${table}"\\([^;]*\\);\\n*`,'g'),'');
}

// 1.0.0 之前建立的本地空间：PublishedSpace 以 ownerId 为主键，Task 还带着 progressPercent。
// 从当前建表语句倒推这两处差异，保证升级路径被真正走到，而不是只测新库。
function legacySchema(){
 const legacyPublishedSpace=`CREATE TABLE "PublishedSpace" (
    "ownerId" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "generation" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT -1,
    "snapshot" JSONB NOT NULL,
    "updatedAt" DATETIME NOT NULL
);`;
 return withoutTable(schemaSQL,'PublishedSpace')
  .replace(`"completed" BOOLEAN DEFAULT false,
    "reflection"`,'"completed" BOOLEAN DEFAULT false,\n    "progressPercent" REAL,\n    "reflection"')
  .replace(`CREATE TABLE "ServerIdentity"`,`${legacyPublishedSpace}\n\n-- CreateTable\nCREATE TABLE "ServerIdentity"`)
  .concat('\nCREATE UNIQUE INDEX "PublishedSpace_workspaceId_key" ON "PublishedSpace"("workspaceId");');
}

it('旧空间的 PublishedSpace 与进度列在打开时升级，评论读取不再报错',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'a-migrate-'));
 const legacy=new DatabaseSync(join(directory,'workspace.sqlite'));
 legacy.exec(legacySchema());
 legacy.exec(`CREATE TABLE WorkspaceMeta(key TEXT PRIMARY KEY,value TEXT NOT NULL);
  CREATE TABLE Asset(hash TEXT PRIMARY KEY,mime TEXT NOT NULL,bytes BLOB NOT NULL);
  CREATE TABLE AssetReference(location TEXT NOT NULL,hash TEXT NOT NULL REFERENCES Asset(hash),PRIMARY KEY(location,hash));
  CREATE TABLE Draft(id TEXT PRIMARY KEY,value TEXT NOT NULL);`);
 legacy.prepare("INSERT INTO WorkspaceMeta(key,value) VALUES('spaceId','legacy-space'),('revision','7')").run();
 legacy.prepare("INSERT INTO User(id,name,email,emailVerified,timezone,updatedAt) VALUES('legacy-space','个人空间','',0,'Asia/Shanghai',CURRENT_TIMESTAMP)").run();
 legacy.prepare("INSERT INTO Task(id,ownerId,title,recordDate,completed,progressPercent,directRecords,version,updatedAt) VALUES('legacy-task','legacy-space','升级前记录','2026-12-01',0,60,1,1,CURRENT_TIMESTAMP)").run();
 legacy.prepare("INSERT INTO PublishedSpace(ownerId,workspaceId,deviceId,generation,revision,snapshot,updatedAt) VALUES('legacy-space','legacy-workspace','device','gen',3,'{\"tasks\":[]}',CURRENT_TIMESTAMP)").run();
 legacy.prepare("INSERT INTO TimeEntry(id,ownerId,taskId,durationSeconds,rawText,note,source,updatedAt) VALUES('entry-parsable','legacy-space','legacy-task',NULL,'15min','','manual-total',CURRENT_TIMESTAMP)").run();
 legacy.prepare("INSERT INTO TimeEntry(id,ownerId,taskId,durationSeconds,rawText,note,source,updatedAt) VALUES('entry-text','legacy-space','legacy-task',NULL,'约半小时','','segment',CURRENT_TIMESTAMP)").run();
 legacy.exec('PRAGMA user_version=1');
 legacy.close();

 const workspace=new LocalWorkspace(directory);
 try{
  await workspace.open();
  const db=workspace.connection;
  expect(Number((db.prepare('PRAGMA user_version').get() as {user_version:number}).user_version)).toBe(SCHEMA_VERSION);
  expect((db.prepare("SELECT name FROM pragma_table_info('PublishedSpace')").all() as {name:string}[]).map(row=>row.name)).toContain('id');
  expect((db.prepare("SELECT name FROM pragma_table_info('Task')").all() as {name:string}[]).map(row=>row.name)).not.toContain('progressPercent');
  const space=db.prepare('SELECT "workspaceId","active" FROM "PublishedSpace"').get() as {workspaceId:string;active:number};
  expect(space.workspaceId).toBe('legacy-workspace');expect(space.active).toBe(1);
  // 纯文字时长升级时折算：能解析的变成秒数并清空原文，解析不了的保留原文等待界面提示修正。
  const parsable=db.prepare('SELECT "durationSeconds","rawText" FROM "TimeEntry" WHERE "id"=\'entry-parsable\'').get() as {durationSeconds:number;rawText:string|null};
  expect(parsable).toEqual({durationSeconds:900,rawText:null});
  const textual=db.prepare('SELECT "durationSeconds","rawText" FROM "TimeEntry" WHERE "id"=\'entry-text\'').get() as {durationSeconds:number|null;rawText:string|null};
  expect(textual).toEqual({durationSeconds:null,rawText:'约半小时'});
  const comments=await workspace.request('comments',{id:'legacy-task'}) as {data:unknown[]};
  expect(comments.data).toEqual([]);
  const task=await workspace.request('task',{id:'legacy-task'}) as {data:{title:string}};
  expect(task.data.title).toBe('升级前记录');
  // 单向迁移前必须留下旧结构完整备份，自动更新失败时仍可恢复。
  const backups=await readdir(join(directory,'backups'));
  const upgrade=backups.find(name=>name.includes('-pre-upgrade-v1-to-'));
  if(!upgrade)throw new Error('没有生成升级前备份');
  const previous=new DatabaseSync(join(directory,'backups',upgrade),{readOnly:true});
  try{
   expect(Number(previous.prepare('PRAGMA user_version').get()?.user_version)).toBe(1);
   expect((previous.prepare("SELECT name FROM pragma_table_info('Task')").all() as {name:string}[]).map(row=>row.name)).toContain('progressPercent');
  }finally{previous.close();}
  expect(workspace.status().lastBackup).toBeTruthy();
 }finally{await workspace.close();await rm(directory,{recursive:true,force:true});}
},30000);

it('结构缺失时给出可执行的中文提示，而不是英文列错误',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'a-migrate-broken-'));
 const broken=new DatabaseSync(join(directory,'workspace.sqlite'));
 broken.exec(withoutTable(schemaSQL,'TimeEntry'));
 broken.exec(`CREATE TABLE WorkspaceMeta(key TEXT PRIMARY KEY,value TEXT NOT NULL);
  CREATE TABLE Asset(hash TEXT PRIMARY KEY,mime TEXT NOT NULL,bytes BLOB NOT NULL);
  CREATE TABLE AssetReference(location TEXT NOT NULL,hash TEXT NOT NULL REFERENCES Asset(hash),PRIMARY KEY(location,hash));
  CREATE TABLE Draft(id TEXT PRIMARY KEY,value TEXT NOT NULL);
  PRAGMA user_version=${SCHEMA_VERSION};`);
 broken.close();
 const workspace=new LocalWorkspace(directory);
 try{await expect(workspace.open()).rejects.toThrow(/TimeEntry 表缺失/);}
 finally{await workspace.close().catch(()=>{});await rm(directory,{recursive:true,force:true});}
},30000);
