import 'dotenv/config';
import pg from 'pg';
import { mkdir, writeFile } from 'node:fs/promises';
const url=new URL(process.env.DATABASE_URL);
if(!['localhost','127.0.0.1'].includes(url.hostname)||url.pathname!=='/daylight')throw new Error('仅允许重置 localhost/daylight 测试业务空间');
const tables=['UserSetting','Node','Document','FolderSetting','Template','RecordGroup','DocumentTask','Task','TimeEntry','HabitDefinition','HabitOccurrence','Tag','TaskTag','CustomField','ViewPreference','ShareGrant','Comment','ImportReceipt','DailyPlanIndex','DocumentMutation'];
const client=new pg.Client({connectionString:process.env.DATABASE_URL});await client.connect();
try{
 const snapshot={};
 for(const table of tables)snapshot[table]=(await client.query('SELECT * FROM "'+table+'"')).rows;
 console.log('Target: localhost/daylight; business rows:',Object.values(snapshot).reduce((sum,rows)=>sum+rows.length,0),'; auth identities retained');
 if(!process.argv.includes('--confirm')){console.log('Dry run only. Pass --confirm to reset authorized test content.');}
 else{
  await mkdir('.local/backups',{recursive:true});
  const path='.local/backups/test-space-'+Date.now()+'.json';
  await writeFile(path,JSON.stringify(snapshot));
  await client.query('BEGIN');
  try{await client.query('TRUNCATE '+tables.map(t=>'"'+t+'"').join(',')+' CASCADE');await client.query('COMMIT');}
  catch(error){await client.query('ROLLBACK');throw error}
  console.log('Business test content reset. Snapshot:',path);
 }
}finally{await client.end()}
