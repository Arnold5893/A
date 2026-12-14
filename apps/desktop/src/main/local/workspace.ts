import {DatabaseSync,backup} from 'node:sqlite';
import {mkdir,readFile,rename,rm,readdir,stat,realpath} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {PrismaClient} from '../../../generated/prisma/client.js';
import type {PrismaClient as CloudClient} from '../../../../api/generated/prisma/client.js';
import {withDatabase} from '../../../../api/src/db/index.js';
import {registerBusinessRoutes,type Handler} from '../../../../api/src/routes/business.js';
import {operations,type Operation,type UserDTO,type TaskDTO,type FieldDTO} from '../../../../../packages/contracts/index.js';
import {NodeSQLite} from './sqlite-adapter.js';
import {schemaSQL,creationModels} from './schema.js';

const hash=(data:string|Uint8Array)=>createHash('sha256').update(data).digest('hex');
const assetPattern=/data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/]+={0,2}/g;
const tokenPattern=/a-asset:([a-f0-9]{64})/g;
const excluded=new Set(['Session','Account','Verification','ShareGrant','PublishedSpace','ServerIdentity']);
/** 本地库结构版本：schema 变更时 +1，并在下方补一条迁移。 */
const SCHEMA_VERSION=2;
const migrations:{version:number;statements:string[]}[]=[
  {version:2,statements:[
    `CREATE TABLE IF NOT EXISTS "TimeSlot" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "ownerId" TEXT NOT NULL,
      "date" TEXT NOT NULL,
      "hour" INTEGER NOT NULL,
      "kind" TEXT NOT NULL DEFAULT 'normal',
      "note" TEXT NOT NULL DEFAULT '',
      "planTaskId" TEXT,
      "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" DATETIME NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS "TimeSlot_ownerId_date_idx" ON "TimeSlot"("ownerId", "date")`,
    `CREATE UNIQUE INDEX IF NOT EXISTS "TimeSlot_ownerId_date_hour_key" ON "TimeSlot"("ownerId", "date", "hour")`,
    `CREATE TABLE IF NOT EXISTS "TimeSlotTask" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "slotId" TEXT NOT NULL,
      "taskId" TEXT NOT NULL,
      "type" TEXT NOT NULL DEFAULT 'work',
      CONSTRAINT "TimeSlotTask_slotId_fkey" FOREIGN KEY ("slotId") REFERENCES "TimeSlot" ("id") ON DELETE CASCADE ON UPDATE CASCADE
    )`,
    `CREATE INDEX IF NOT EXISTS "TimeSlotTask_taskId_idx" ON "TimeSlotTask"("taskId")`,
    `CREATE UNIQUE INDEX IF NOT EXISTS "TimeSlotTask_slotId_taskId_key" ON "TimeSlotTask"("slotId", "taskId")`,
    `ALTER TABLE "Document" ADD COLUMN "reportPending" BOOLEAN NOT NULL DEFAULT false`
  ]}
];
type Table={name:string;columns:string[]};
export type BackupStatus={path:string;backupDirectory:string;lastBackup:string|null;error:string|null;unencrypted:true;sharingPaused:boolean};
export class LocalWorkspace {
 readonly path:string;connection!:DatabaseSync;client!:PrismaClient;ownerId='';
 private routes=new Map<string,{handler:Handler;envelope:boolean}>();private tables:Table[]=[];
 private lastRevision=-1;private lastBackup:string|null=null;private backupError:string|null=null;
 private backupDirectory:string;private chain:Promise<unknown>=Promise.resolve();
 constructor(readonly directory:string){this.path=join(directory,'workspace.sqlite');this.backupDirectory=join(directory,'backups');}
 async open(){
  await mkdir(this.directory,{recursive:true});
  this.connection=new DatabaseSync(this.path,{timeout:5000});
  const db=this.connection;db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON;');
  if(db.prepare('PRAGMA journal_mode').get()?.journal_mode!=='wal'||db.prepare('PRAGMA synchronous').get()?.synchronous!==2||db.prepare('PRAGMA foreign_keys').get()?.foreign_keys!==1)throw new Error('本地存储无法启用所需的事务保护配置');
  // Keep native LIKE's matching algorithm, with Unicode-aware case conversion.
  db.function('lower',{deterministic:true},value=>value==null?null:String(value).toLowerCase());
  const version=Number(db.prepare('PRAGMA user_version').get()?.user_version);
  if(version>SCHEMA_VERSION)throw new Error('此空间由更新版本创建，请升级应用后打开');
  if(!version){db.exec('BEGIN IMMEDIATE');try{db.exec(schemaSQL);db.exec(`CREATE TABLE WorkspaceMeta(key TEXT PRIMARY KEY,value TEXT NOT NULL);CREATE TABLE Asset(hash TEXT PRIMARY KEY,mime TEXT NOT NULL,bytes BLOB NOT NULL);CREATE TABLE AssetReference(location TEXT NOT NULL,hash TEXT NOT NULL REFERENCES Asset(hash),PRIMARY KEY(location,hash));CREATE TABLE Draft(id TEXT PRIMARY KEY,value TEXT NOT NULL);PRAGMA user_version=${SCHEMA_VERSION};`);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}}
  else if(version<SCHEMA_VERSION){
   // 升级前先做一份完整备份；备份失败就不动数据。
   await this.createBackup(true);
   this.migrate(version);
  }
  this.tables=(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all() as {name:string}[]).filter(t=>!excluded.has(t.name)).map(t=>({name:t.name,columns:(db.prepare(`PRAGMA table_info("${t.name}")`).all() as {name:string}[]).map(c=>c.name)}));
  this.client=new PrismaClient({adapter:new NodeSQLite(db,v=>this.encode(v),v=>this.decode(v))});
  // SQLite does not have PostgreSQL's `mode` filter. LIKE remains the common filter.
  const normalize=(v:unknown):unknown=>Array.isArray(v)?v.map(normalize):v&&typeof v==='object'&&!(v instanceof Date)&&!(v instanceof Uint8Array)?Object.fromEntries(Object.entries(v).filter(([k])=>k!=='mode').map(([k,x])=>[k,normalize(x)])):v;
  this.client=this.client.$extends({query:{$allModels:{$allOperations:({args,query,operation,model})=>{
   const next:Record<string,unknown>='where'in args?{...args,where:normalize(args.where)}:{...args};
   // SQLite CURRENT_TIMESTAMP has second precision. Preserve the existing creation
   // order for consecutive new records by supplying millisecond timestamps.
   const stamp=(data:unknown):unknown=>Array.isArray(data)?data.map(stamp):data&&typeof data==='object'?{...data,createdAt:(data as {createdAt?:unknown}).createdAt??new Date()}:data;
   if(creationModels.includes(model)){if(['create','createMany','createManyAndReturn'].includes(operation))next.data=stamp(next.data);if(operation==='upsert')next.create=stamp(next.create);}
   return query(next as typeof args);
  }}}}) as unknown as PrismaClient;
  this.ownerId=this.meta('spaceId')??randomUUID();this.setMeta('spaceId',this.ownerId);
  if(!this.meta('revision'))this.setMeta('revision','0');
  await this.client.user.upsert({where:{id:this.ownerId},create:{id:this.ownerId,name:'个人空间',email:'',timezone:Intl.DateTimeFormat().resolvedOptions().timeZone},update:{}});
  registerBusinessRoutes((method,path,handler,envelope=true)=>{this.routes.set(`${method} ${path}`,{handler,envelope});});
  this.backupDirectory=this.meta('backupDirectory')??this.backupDirectory;
  this.lastBackup=this.meta('lastBackup');this.lastRevision=Number(this.meta('backupRevision')??-1);
  // A restored backup is data, never an authorization to resume publishing.
  if(this.meta('restored')==='true'){this.setMeta('sharingPaused','true');this.setMeta('restored','false');}
 }
 meta(key:string){return (this.connection.prepare('SELECT value FROM WorkspaceMeta WHERE key=?').get(key) as {value:string}|undefined)?.value??null;}
 setMeta(key:string,value:string){this.connection.prepare('INSERT INTO WorkspaceMeta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key,value);}
 /** 顺序执行结构迁移；单条语句只在“已存在”时忽略，其余错误整体回滚。 */
 private migrate(from:number){
  const steps=migrations.filter(step=>step.version>from).sort((a,b)=>a.version-b.version);
  if(!steps.length){this.connection.exec(`PRAGMA user_version=${SCHEMA_VERSION}`);return;}
  this.connection.exec('BEGIN IMMEDIATE');
  try{
   for(const step of steps)for(const statement of step.statements){
    try{this.connection.exec(statement);}catch(error){
     if(!/duplicate column name|already exists/i.test(String((error as Error).message)))throw error;
    }
   }
   this.connection.exec(`PRAGMA user_version=${SCHEMA_VERSION}`);
   this.connection.exec('COMMIT');
  }catch(error){
   this.connection.exec('ROLLBACK');
   throw new Error(`本地数据升级失败，已保留升级前备份：${(error as Error).message}`);
  }
 }
 serial<T>(fn:()=>Promise<T>):Promise<T>{const next=this.chain.catch(()=>{}).then(fn);this.chain=next;return next;}
 private encode(value:string){return value.replaceAll('a-escape:','a-escape:e').replaceAll('a-asset:','a-escape:a').replace(assetPattern,source=>{const [header,data]=source.split(',');const bytes=Buffer.from(data,'base64');const id=hash(bytes);this.connection.prepare('INSERT OR IGNORE INTO Asset(hash,mime,bytes) VALUES(?,?,?)').run(id,header.slice(5,-7),bytes);return `a-asset:${id}`;});}
 private decode(value:string){return value.replace(tokenPattern,(_all,id:string)=>{const asset=this.connection.prepare('SELECT mime,bytes FROM Asset WHERE hash=?').get(id) as {mime:string;bytes:Uint8Array}|undefined;if(!asset)throw new Error('原始附件缺失，请从备份恢复');return `data:${asset.mime};base64,${Buffer.from(asset.bytes).toString('base64')}`;}).replace(/a-escape:([ea])/g,(_m,kind:string)=>kind==='e'?'a-escape:':'a-asset:');}
 private references(){
  this.connection.exec('DELETE FROM AssetReference');
  const insert=this.connection.prepare('INSERT OR IGNORE INTO AssetReference(location,hash) VALUES(?,?)');
  for(const table of this.tables.filter(t=>!['Asset','AssetReference','WorkspaceMeta'].includes(t.name))){
   const rows=this.connection.prepare(`SELECT rowid,* FROM "${table.name}"`).all();
   for(const row of rows)for(const [column,value] of Object.entries(row))if(typeof value==='string')for(const match of value.matchAll(tokenPattern))insert.run(`${table.name}:${String(row.rowid)}:${column}`,match[1]);
  }
 }
 async user():Promise<UserDTO>{const user=await this.client.user.findUniqueOrThrow({where:{id:this.ownerId}});return {id:user.id,name:user.name,email:'',timezone:user.timezone};}
 async request(operation:Operation,input:Record<string,unknown>={}){
  // Match the existing JSON contract: omit undefined, retain null, false and zero.
  input=JSON.parse(JSON.stringify(input));
  const [method,path]=operations[operation];const route=this.routes.get(`${method} ${path}`);if(!route)throw new Error('未知本地操作');
  const params:Record<string,string>={};const rest={...input};for(const name of path.matchAll(/:([A-Za-z]+)/g)){params[name[1]]=String(rest[name[1]]??'');delete rest[name[1]];}
  const db=this.connection;db.exec('BEGIN IMMEDIATE');const before=Number(db.prepare('SELECT total_changes() n').get()?.n);
  try{
   const data=await withDatabase(this.client as unknown as CloudClient,()=>route.handler({ownerId:this.ownerId,params,query:method==='GET'?Object.fromEntries(Object.entries(rest).filter(([,v])=>v!==undefined).map(([k,v])=>[k,String(v)])):{},body:method==='GET'?undefined:rest}));
   if(operation==='permanentlyDeleteNode')for(const id of (data as {deletedIds:string[]}).deletedIds)db.prepare('DELETE FROM Draft WHERE id=?').run(id);
   const changed=Number(db.prepare('SELECT total_changes() n').get()?.n)>before;
   if(changed){this.references();this.collectAssets();this.setMeta('revision',String(this.revision()+1));if(!['savePreference','settings','comment','editComment','deleteComment'].includes(operation))this.setMeta('shareRevision',String(this.sharingRevision()+1));}
   db.exec('COMMIT');return JSON.parse(JSON.stringify(route.envelope?{data}:data));
  }catch(e){if(db.isTransaction)db.exec('ROLLBACK');throw e;}
 }
 revision(){return Number(this.meta('revision')??0);}
 sharingRevision(){return Number(this.meta('shareRevision')??0);}
 draft(id:string,value?:unknown){if(value===undefined){const row=this.connection.prepare('SELECT value FROM Draft WHERE id=?').get(id) as {value:string}|undefined;return row?JSON.parse(this.decode(row.value)):null;}this.connection.exec('BEGIN IMMEDIATE');try{this.connection.prepare('INSERT INTO Draft(id,value) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET value=excluded.value').run(id,this.encode(JSON.stringify(value)));this.references();this.collectAssets();this.setMeta('revision',String(this.revision()+1));this.connection.exec('COMMIT');}catch(e){this.connection.exec('ROLLBACK');throw e;}}
 private collectAssets(){this.connection.exec('DELETE FROM Asset WHERE hash NOT IN (SELECT hash FROM AssetReference)');}
 clearDraft(id:string){this.connection.exec('BEGIN IMMEDIATE');try{this.connection.prepare('DELETE FROM Draft WHERE id=?').run(id);this.references();this.collectAssets();this.setMeta('revision',String(this.revision()+1));this.connection.exec('COMMIT');}catch(e){this.connection.exec('ROLLBACK');throw e;}}
 status():BackupStatus{return {path:this.path,backupDirectory:this.backupDirectory,lastBackup:this.lastBackup,error:this.backupError,unencrypted:true,sharingPaused:this.meta('sharingPaused')==='true'};}
 async chooseBackupDirectory(path:string){await mkdir(path,{recursive:true});this.backupDirectory=path;this.lastRevision=-1;this.lastBackup=null;this.setMeta('backupDirectory',path);this.connection.prepare("DELETE FROM WorkspaceMeta WHERE key IN ('lastBackup','backupRevision','lastBackupFile')").run();return this.status();}
 async createBackup(force=false){
  if(!force&&this.lastRevision===this.revision()){const previous=this.meta('lastBackupFile');if(previous&&await stat(previous).then(()=>true,()=>false))return this.status();}
  const name=`A-${new Date().toISOString().replace(/[:.]/g,'-')}-${randomUUID().slice(0,8)}.sqlite`;const target=join(this.backupDirectory,name);const temporary=target+'.tmp';
  try{await mkdir(this.backupDirectory,{recursive:true});await backup(this.connection,temporary);const check=new DatabaseSync(temporary,{readOnly:true});try{if(check.prepare('PRAGMA integrity_check').get()?.integrity_check!=='ok')throw new Error('备份完整性校验失败');}finally{check.close();}await rename(temporary,target);this.lastBackup=new Date().toISOString();this.lastRevision=this.revision();this.setMeta('lastBackup',this.lastBackup);this.setMeta('lastBackupFile',target);this.setMeta('backupRevision',String(this.lastRevision));this.backupError=null;await this.rotate();return this.status();}catch(e){this.backupError=(e as Error).message;await rm(temporary,{force:true}).catch(()=>{});throw e;}
 }
 private async rotate(){
  const names=(await readdir(this.backupDirectory)).filter(n=>/^A-\d{4}-.*\.sqlite$/.test(n)).sort().reverse();
  const keep=new Set(names.slice(0,24));const days=new Set<string>(),weeks=new Set<number>();
  for(const name of names){const date=name.slice(2,12);const week=Math.floor(Date.parse(date)/604800000);if(days.size<7&&!days.has(date)){keep.add(name);days.add(date);}if(weeks.size<4&&!weeks.has(week)){keep.add(name);weeks.add(week);}}
  for(const name of names)if(!keep.has(name))await rm(join(this.backupDirectory,name),{force:true});
 }
 async exportJSON(){
  let estimated=0;for(const table of this.tables){const expression=table.columns.map(c=>`coalesce(length("${c}"),0)`).join('+');estimated+=Number(this.connection.prepare(`SELECT coalesce(sum(${expression}),0) bytes FROM "${table.name}"`).get()?.bytes??0);}
  if(estimated>128*1024*1024)throw new Error('空间较大，请使用“导出完整空间备份”，避免 JSON 编码占用过多内存');
  const tables:Record<string,unknown[]>={};
  for(const table of this.tables){if(['WorkspaceMeta','AssetReference'].includes(table.name))continue;tables[table.name]=this.connection.prepare(`SELECT * FROM "${table.name}"`).all().map(row=>Object.fromEntries(Object.entries(row).map(([k,v])=>[k,v instanceof Uint8Array?{$bytes:Buffer.from(v).toString('base64')}:v])));}
  const data={format:'A-workspace',version:1,spaceId:this.ownerId,exportedAt:new Date().toISOString(),tables};
  const result=JSON.stringify({...data,checksum:hash(JSON.stringify(data))},null,2);if(Buffer.byteLength(result)>256*1024*1024)throw new Error('JSON 超过 256 MiB，请导出完整空间备份');return result;
 }
 async exportBackup(target:string){
  const actual=await realpath(target).catch(()=>resolve(target));if(actual.toLowerCase()===(await realpath(this.path)).toLowerCase())throw new Error('不能覆盖正在使用的空间数据库');
  const temporary=target+`.${randomUUID()}.tmp`;try{await backup(this.connection,temporary);const check=new DatabaseSync(temporary,{readOnly:true});try{if(check.prepare('PRAGMA integrity_check').get()?.integrity_check!=='ok')throw new Error('导出完整性校验失败');}finally{check.close();}await rename(temporary,target);}finally{await rm(temporary,{force:true});}
 }
 async restore(source:string){
  await this.createBackup(true);
  const size=(await stat(source)).size;if(!size)throw new Error('备份文件为空');
  const temp=join(this.directory,`restore-${randomUUID()}.sqlite`);let candidate:DatabaseSync|undefined;
  try{
   const header=Buffer.alloc(16);const {open}=await import('node:fs/promises');const handle=await open(source,'r');try{await handle.read(header,0,16,0);}finally{await handle.close();}
   if(header.toString()==='SQLite format 3\0'){const input=new DatabaseSync(source,{readOnly:true});try{await backup(input,temp);}finally{input.close();}candidate=new DatabaseSync(temp);}
   else{
    if(size>256*1024*1024)throw new Error('JSON 超过 256 MiB，请使用 SQLite 备份恢复');
    const raw=JSON.parse(await readFile(source,'utf8')) as {format:string;version:number;spaceId:string;exportedAt:string;checksum:string;tables:Record<string,Record<string,unknown>[]>};const {checksum,...data}=raw;
    if(raw.format!=='A-workspace'||raw.version!==1||checksum!==hash(JSON.stringify(data)))throw new Error('导出包格式或校验值不正确');
    candidate=new DatabaseSync(temp);candidate.exec(schemaSQL);candidate.exec('CREATE TABLE WorkspaceMeta(key TEXT PRIMARY KEY,value TEXT NOT NULL);CREATE TABLE Asset(hash TEXT PRIMARY KEY,mime TEXT NOT NULL,bytes BLOB NOT NULL);CREATE TABLE AssetReference(location TEXT NOT NULL,hash TEXT NOT NULL REFERENCES Asset(hash),PRIMARY KEY(location,hash));CREATE TABLE Draft(id TEXT PRIMARY KEY,value TEXT NOT NULL);PRAGMA user_version=1;PRAGMA foreign_keys=OFF;BEGIN;');
    for(const [name,rows] of Object.entries(raw.tables)){const table=this.tables.find(t=>t.name===name);if(!table||['WorkspaceMeta','AssetReference'].includes(name)||!Array.isArray(rows))throw new Error('导出包包含未知数据表');for(const row of rows){const keys=Object.keys(row);if(keys.some(k=>!table.columns.includes(k)))throw new Error('导出包包含未知字段');const values=keys.map(k=>{const v=row[k];if(v&&typeof v==='object'&&'$bytes'in v)return Buffer.from(String(v.$bytes),'base64');if(v!==null&&typeof v!=='string'&&typeof v!=='number')throw new Error('字段格式不正确');return v;});candidate.prepare(`INSERT INTO "${name}" (${keys.map(k=>`"${k}"`).join(',')}) VALUES(${keys.map(()=>'?').join(',')})`).run(...values);}}
    candidate.exec('COMMIT;PRAGMA foreign_keys=ON;');candidate.prepare('INSERT INTO WorkspaceMeta VALUES(?,?)').run('spaceId',raw.spaceId);
   }
   if(candidate.prepare('PRAGMA user_version').get()?.user_version!==1||candidate.prepare('PRAGMA integrity_check').get()?.integrity_check!=='ok'||candidate.prepare('PRAGMA foreign_key_check').all().length)throw new Error('空间版本或完整性校验失败');
   if(candidate.prepare("SELECT name FROM sqlite_master WHERE type IN ('trigger','view')").all().length)throw new Error('备份包含不允许的数据库脚本');
   const structure="SELECT type,name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' AND type IN ('table','index') ORDER BY type,name";
   if(JSON.stringify(candidate.prepare(structure).all())!==JSON.stringify(this.connection.prepare(structure).all()))throw new Error('数据库结构与本版本不兼容');
   for(const table of this.tables)candidate.prepare(`SELECT ${table.columns.map(c=>`"${c}"`).join(',')} FROM "${table.name}" LIMIT 0`).all();
   for(const asset of candidate.prepare('SELECT * FROM Asset').all() as {hash:string;mime:string;bytes:Uint8Array}[])if(hash(asset.bytes)!==asset.hash)throw new Error('附件内容校验失败');
   for(const table of this.tables.filter(t=>!['Asset','AssetReference','WorkspaceMeta'].includes(t.name)))for(const row of candidate.prepare(`SELECT * FROM "${table.name}"`).all())for(const value of Object.values(row))if(typeof value==='string')for(const m of value.matchAll(tokenPattern))if(!candidate.prepare('SELECT hash FROM Asset WHERE hash=?').get(m[1]))throw new Error('原始附件缺失');
   const profile=candidate.prepare('SELECT id FROM User').all();if(profile.length!==1)throw new Error('个人空间身份不正确');
   candidate.prepare('INSERT INTO WorkspaceMeta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run('spaceId',String(profile[0].id));
   candidate.prepare('INSERT INTO WorkspaceMeta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run('restored','true');
   candidate.prepare('INSERT INTO WorkspaceMeta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run('backupDirectory',this.backupDirectory);
   candidate.prepare("DELETE FROM WorkspaceMeta WHERE key IN ('lastBackup','backupRevision','lastBackupFile')").run();
   candidate.close();candidate=undefined;
   await this.client.$disconnect();this.connection.close();
   const previous=this.path+'.previous';await rename(this.path,previous);try{await rename(temp,this.path);await this.open();}catch(e){await rm(this.path,{force:true});await rename(previous,this.path);await this.open();throw e;}await rm(previous,{force:true});return this.status();
  }finally{candidate?.close();await rm(temp,{force:true});}
 }
 async projection(){
  const tasks:TaskDTO[]=[];let cursor:string|undefined;do{const page=await this.request('records',{limit:200,fullReflection:true,cursor}) as {data:TaskDTO[];meta:{nextCursor:string|null}};tasks.push(...page.data);cursor=page.meta.nextCursor??undefined;}while(cursor);
  const fields=(await this.request('fields') as {data:FieldDTO[]}).data;
  // Projection only: no document bodies, private comments, filesystem paths or credentials.
  const labels=new Map((await this.client.node.findMany({select:{id:true,title:true}})).map(n=>[n.id,n.title]));
  return {workspaceId:this.ownerId,revision:this.sharingRevision(),tasks:tasks.map(t=>{const {dailyDocumentId:_d,linkedDocumentId:_l,calendarOverride:_c,recordsOverride:_r,...value}=t;const values=Object.fromEntries(fields.filter(f=>Object.hasOwn(t.customValues,f.id)).map(f=>[f.id,t.customValues[f.id]]));for(const field of fields)if(field.type==='relation'&&Object.hasOwn(values,field.id))values[field.id]=typeof values[field.id]==='string'?labels.get(values[field.id] as string)??null:null;return {...value,customValues:values};}),fields};
 }
 async close(){await this.client?.$disconnect();this.connection?.close();}
}
