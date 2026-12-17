import type {DatabaseSync} from 'node:sqlite';
import {schemaSQL} from './schema.js';
import {parseDurationInput} from '../../../../../packages/records/duration.js';

// 本地空间的表结构由 schema.ts 生成，只有新空间才整份建表；已存在的空间必须逐版本升级，
// 否则新增字段会在运行时变成 "no such column" 之类的英文报错。每个版本只追加一步，
// 升级完统一用 schemaSQL 做一次差异校验，漏改会立刻暴露而不是拖着坏数据继续跑。
export const SCHEMA_VERSION=3;

const columnNames=(db:DatabaseSync,table:string)=>(db.prepare(`PRAGMA table_info("${table}")`).all() as {name:string}[]).map(c=>c.name);
const tableNames=(db:DatabaseSync)=>(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all() as {name:string}[]).map(t=>t.name);
const hasColumn=(db:DatabaseSync,table:string,column:string)=>columnNames(db,table).includes(column);

/** 期望结构：直接读建表语句，保证与新建空间完全一致。 */
function expectedSchema(){
 const tables=new Map<string,string[]>();
 for(const block of schemaSQL.matchAll(/CREATE TABLE "([^"]+)" \(([\s\S]*?)\n\);/g)){
  const columns=[...block[2].matchAll(/\n\s*"([^"]+)"/g)].map(match=>match[1]);
  tables.set(block[1],columns);
 }
 return tables;
}

function verify(db:DatabaseSync){
 const present=new Set(tableNames(db));
 const problems:string[]=[];
 for(const [table,columns] of expectedSchema()){
  if(!present.has(table)){problems.push(`${table} 表缺失`);continue;}
  const actual=columnNames(db,table);
  for(const column of columns)if(!actual.includes(column))problems.push(`${table}.${column}`);
 }
 if(problems.length)throw new Error(`本地空间结构缺少 ${problems.slice(0,6).join('、')}${problems.length>6?` 等 ${problems.length} 处`:''}，请从最近的备份恢复，或在设置 → 工作区新建空白空间`);
}

// 账号可绑定多个共享空间之前，PublishedSpace 以 ownerId 为主键，没有 id/active/createdAt。
// 旧行按 ownerId 生成新的独立 id 并标记为当前共享内容，历史快照不丢。
function upgradePublishedSpace(db:DatabaseSync){
 if(!tableNames(db).includes('PublishedSpace'))return;
 if(!hasColumn(db,'PublishedSpace','id')){
  db.exec(`CREATE TABLE "PublishedSpace_upgrade" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "ownerId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "generation" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT -1,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "snapshot" JSONB NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
  );
  INSERT INTO "PublishedSpace_upgrade"("id","ownerId","workspaceId","deviceId","generation","revision","active","snapshot","createdAt","updatedAt")
    SELECT lower(hex(randomblob(16))),"ownerId","workspaceId","deviceId","generation","revision",true,"snapshot",CURRENT_TIMESTAMP,"updatedAt" FROM "PublishedSpace";
  DROP TABLE "PublishedSpace";
  ALTER TABLE "PublishedSpace_upgrade" RENAME TO "PublishedSpace";
  CREATE UNIQUE INDEX "PublishedSpace_workspaceId_key" ON "PublishedSpace"("workspaceId");
  CREATE INDEX "PublishedSpace_ownerId_active_idx" ON "PublishedSpace"("ownerId","active");`);
  return;
 }
 if(!hasColumn(db,'PublishedSpace','active'))db.exec('ALTER TABLE "PublishedSpace" ADD COLUMN "active" BOOLEAN NOT NULL DEFAULT true');
 if(!hasColumn(db,'PublishedSpace','createdAt'))db.exec('ALTER TABLE "PublishedSpace" ADD COLUMN "createdAt" DATETIME');
}

function dropProgressColumn(db:DatabaseSync){
 if(!tableNames(db).includes('Task'))return;
 if(!hasColumn(db,'Task','progressPercent'))return;
 // SQLite 3.35+ 才能删列；更旧的版本留着这一列不影响读写，Prisma 只按 schema 取字段。
 try{db.exec('ALTER TABLE "Task" DROP COLUMN "progressPercent"');}catch{/* older sqlite keeps the dead column */}
}

// 用时分段曾经允许「纯文字」，既不计入合计又会在界面上产生「0 分钟 · 有未解析用时」。
// 升级时把能解析的文字折算成秒数；解析不了的保留原文，由界面提示逐条修正。
function normalizeTimeEntryText(db:DatabaseSync){
 if(!tableNames(db).includes('TimeEntry'))return;
 const rows=db.prepare('SELECT "id","rawText" FROM "TimeEntry" WHERE "rawText" IS NOT NULL').all() as {id:string;rawText:string}[];
 const update=db.prepare('UPDATE "TimeEntry" SET "durationSeconds"=?, "rawText"=NULL WHERE "id"=?');
 const remove=db.prepare('DELETE FROM "TimeEntry" WHERE "id"=?');
 for(const row of rows){
  const parsed=parseDurationInput(row.rawText??'');
  if(parsed.error)continue;
  if(parsed.seconds===null)remove.run(row.id);else update.run(parsed.seconds,row.id);
 }
}

const steps:{version:number;upgrade:(db:DatabaseSync)=>void}[]=[
 {version:2,upgrade:db=>{upgradePublishedSpace(db);dropProgressColumn(db);}},
 {version:3,upgrade:db=>{normalizeTimeEntryText(db);}},
];

export function migrate(db:DatabaseSync){
 const version=Number(db.prepare('PRAGMA user_version').get()?.user_version);
 if(version>SCHEMA_VERSION)throw new Error('此空间由更新版本创建，请升级应用后打开');
 if(version>=SCHEMA_VERSION){verify(db);return;}
 db.exec('BEGIN IMMEDIATE');
 try{
  for(const step of steps)if(step.version>version){step.upgrade(db);db.exec(`PRAGMA user_version=${step.version}`);}
  verify(db);
  db.exec('COMMIT');
 }catch(e){if(db.isTransaction)db.exec('ROLLBACK');throw e;}
}
