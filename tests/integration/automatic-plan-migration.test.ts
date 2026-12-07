import {randomUUID} from 'node:crypto';
import {readdir,readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {Client} from 'pg';
import {expect,it} from 'vitest';
it('旧关闭状态迁移不改文档正文、事项事实或用时，且可重复执行',async()=>{
 const url=process.env.TEST_DATABASE_URL??'postgresql://daylight:daylight_local@localhost:5432/daylight_test';if(!new URL(url).pathname.endsWith('_test'))throw Error('Only test databases');const client=new Client({connectionString:url}),schema=`automatic_plan_${randomUUID().replaceAll('-','')}`,migration='202612060002_plan_automatic_membership',directory=resolve('apps/api/prisma/migrations');await client.connect();
 try{await client.query(`CREATE SCHEMA "${schema}"`);await client.query(`SET search_path TO "${schema}"`);for(const name of (await readdir(directory)).filter(n=>n<migration&&n!=='migration_lock.toml').sort())await client.query(await readFile(resolve(directory,name,'migration.sql'),'utf8'));
 await client.query(`
 INSERT INTO "Node"(id,"ownerId",kind,title,"updatedAt") VALUES ('plan','owner','document','旧计划',NOW());
 INSERT INTO "Document"("nodeId",content,"calendarDefault","recordsDefault") VALUES ('plan','{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"正文原样保留"}]}]}',FALSE,FALSE);
 INSERT INTO "DailyPlanIndex"("ownerId","folderId","recordDate","documentId") VALUES ('owner','folder','2090-01-01','plan');
 INSERT INTO "RecordGroup"(id,"documentId","nodeIdInEditor","calendarEnabled","recordsEnabled") VALUES ('group','plan','node',FALSE,FALSE);
 INSERT INTO "Task"(id,"ownerId",title,"recordDate",completed,"progressPercent",reflection,"dailyDocumentId","calendarOverride","recordsOverride","updatedAt") VALUES ('task','owner','保留事项','2090-01-01',TRUE,72,'保留说明','plan',FALSE,FALSE,NOW());
 INSERT INTO "DocumentTask"(id,"documentId","groupId","taskId") VALUES ('reference','plan','group','task');
 INSERT INTO "TimeEntry"(id,"ownerId","taskId","durationSeconds","updatedAt") VALUES ('entry','owner','task',180,NOW());
 INSERT INTO "NodeConnection"("nodeId",calendar,records) VALUES ('plan',FALSE,FALSE);
 `);
 const before=(await client.query('SELECT title,"recordDate",completed,"progressPercent",reflection FROM "Task"')).rows;const body=(await client.query('SELECT content FROM "Document"')).rows;const sql=await readFile(resolve(directory,migration,'migration.sql'),'utf8');await client.query(`INSERT INTO "Task"(id,"ownerId",title,"calendarOverride","recordsOverride","updatedAt") VALUES ('undated','owner','保留无日期记录',TRUE,TRUE,NOW())`);await client.query(sql);await client.query(sql);
 expect((await client.query('SELECT title,"recordDate",completed,"progressPercent",reflection FROM "Task" WHERE id=\'task\'')).rows).toEqual(before);expect((await client.query('SELECT content FROM "Document"')).rows).toEqual(body);expect((await client.query('SELECT "durationSeconds" FROM "TimeEntry"')).rows).toEqual([{durationSeconds:180}]);expect((await client.query('SELECT "calendarOverride","recordsOverride" FROM "Task"')).rows).toEqual([{calendarOverride:null,recordsOverride:null},{calendarOverride:null,recordsOverride:null}]);expect((await client.query('SELECT "directCalendar","directRecords" FROM "Task" WHERE id=\'undated\'')).rows).toEqual([{directCalendar:true,directRecords:true}]);expect((await client.query('SELECT "calendarEnabled","recordsEnabled" FROM "RecordGroup"')).rows).toEqual([{calendarEnabled:true,recordsEnabled:true}]);expect((await client.query('SELECT * FROM "NodeConnection"')).rows).toHaveLength(0);expect((await client.query('SELECT count(*)::int AS n FROM "DocumentTask"')).rows[0].n).toBe(1);
 }finally{await client.query('SET search_path TO public');await client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await client.end();}
},30000);
