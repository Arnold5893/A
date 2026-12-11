import {it,expect} from 'vitest';
import {mkdtemp,writeFile,rm,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {LocalWorkspace} from '../../apps/desktop/src/main/local/workspace.js';
it('persists offline domain data and restores a full portable export with original assets',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'a-local-'));const workspace=new LocalWorkspace(directory);
 try{
  await workspace.open();const boot=await workspace.request('bootstrap') as {data:{nodes:{id:string}[]}};expect(boot.data.nodes.length).toBeGreaterThan(0);
  const precise=new Date('2026-12-07T14:12:34.567Z');const preciseRow=await workspace.client.task.create({data:{ownerId:workspace.ownerId,title:'时间精度',createdAt:precise}});expect(preciseRow.createdAt.toISOString()).toBe(precise.toISOString());
  const literal='a-asset:'+ 'f'.repeat(64)+' a-escape:a a-escape:e';const literalRow=(await workspace.request('createTask',{title:literal,directRecords:true}) as {data:{id:string}}).data;expect((await workspace.request('task',{id:literalRow.id}) as {data:{title:string}}).data.title).toBe(literal);
  await workspace.request('createTask',{title:'Äpfel 中文',directRecords:true});expect((await workspace.request('records',{q:'äPFEL',limit:50}) as {data:{title:string}[]}).data.map(t=>t.title)).toContain('Äpfel 中文');
  const settings={sorting:[{id:'title',desc:false}],completion:undefined,dateFilter:{mode:'past',unit:'week',count:2},visibility:{completed:false},sizing:{title:0}};
  await workspace.request('savePreference',{contextKey:'records',...settings});
  expect((await workspace.request('preference',{contextKey:'records'}) as {data:{settings:unknown}}).data.settings).toEqual(JSON.parse(JSON.stringify(settings)));
  const record=await workspace.request('createTask',{title:'离线测试',directRecords:true,recordDate:'2026-12-07'}) as {data:{id:string}};
  const document=await workspace.request('createNode',{kind:'document',title:'正文'}) as {data:{id:string}};
  const doc=await workspace.request('document',{id:document.data.id}) as {data:{version:number}};
  const image='data:image/png;base64,iVBORw0KGgo=';
  await workspace.request('saveDocument',{id:document.data.id,content:{type:'doc',content:[{type:'image',attrs:{src:image}}]},schemaVersion:1,expectedVersion:doc.data.version,clientMutationId:crypto.randomUUID()});
  expect(workspace.connection.prepare('SELECT count(*) n FROM Asset').get()?.n).toBe(1);
  expect(String(workspace.connection.prepare('SELECT content FROM Document WHERE nodeId=?').get(document.data.id)?.content)).not.toContain('base64');
  await workspace.createBackup(true);expect(workspace.status().lastBackup).toBeTruthy();
  const path=join(directory,'export.json');await writeFile(path,await workspace.exportJSON());
  await workspace.request('deleteTask',{id:record.data.id});
  await workspace.restore(path);
  expect((await workspace.request('task',{id:record.data.id}) as {data:{title:string}}).data.title).toBe('离线测试');
  expect(JSON.stringify(await workspace.request('document',{id:document.data.id}))).toContain(image);
  expect(workspace.status().sharingPaused).toBe(true);
  await workspace.request('deleteNode',{id:document.data.id});expect(workspace.connection.prepare('SELECT count(*) n FROM Asset').get()?.n).toBe(1);
  await workspace.request('permanentlyDeleteNode',{id:document.data.id,confirm:true});expect(workspace.connection.prepare('SELECT count(*) n FROM Asset').get()?.n).toBe(0);
 }finally{await workspace.close();await rm(directory,{recursive:true,force:true});}
},30000);

it('a failed write rolls back both the record and newly stored original asset',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'a-atomic-'));const w=new LocalWorkspace(directory);
 try{await w.open();const row=(await w.request('createTask',{title:'原始记录',directRecords:true}) as {data:{id:string;version:number}}).data;const revision=w.revision();
  w.connection.exec(`CREATE TRIGGER fail_write BEFORE UPDATE ON Task BEGIN SELECT RAISE(ABORT,'Test: storage write failed'); END;`);
  await expect(w.request('updateTask',{id:row.id,expectedVersion:row.version,title:'不得提交',reflection:'data:image/png;base64,iVBORw0KGgo='})).rejects.toThrow();
  expect(w.revision()).toBe(revision);expect(w.connection.prepare('SELECT count(*) n FROM Asset').get()?.n).toBe(0);expect((await w.request('task',{id:row.id}) as {data:{title:string}}).data.title).toBe('原始记录');
 }finally{await w.close();await rm(directory,{recursive:true,force:true});}
});

it('automatic backup skips unchanged data; damaged restore preserves current data and binary backup restores zero/false and metadata',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'a-backup-'));const w=new LocalWorkspace(directory);
 try{await w.open();await w.request('bootstrap');const field=(await w.request('createField',{name:'优先级',type:'multi',options:['高','中','低']}) as {data:{id:string}}).data;
  const row=(await w.request('createTask',{title:'备份记录',directRecords:true}) as {data:{id:string;version:number}}).data;
  await w.request('updateTask',{id:row.id,expectedVersion:row.version,completed:false,progressPercent:0,customValues:{[field.id]:['高','低']}});
  await w.request('addTime',{id:row.id,durationSeconds:0,note:'零值必须保留'});
  await w.request('comment',{id:row.id,body:'私人评论',clientMutationId:crypto.randomUUID()});
  await w.createBackup();const names=await readdir(w.status().backupDirectory);await w.createBackup();expect(await readdir(w.status().backupDirectory)).toEqual(names);
  const broken=join(directory,'broken.json');await writeFile(broken,'{"format":"A-workspace","version":1,"tables":{},"checksum":"broken"}');await expect(w.restore(broken)).rejects.toThrow();expect((await w.request('task',{id:row.id}) as {data:{title:string}}).data.title).toBe('备份记录');
  await w.request('deleteTask',{id:row.id});await w.restore(join(w.status().backupDirectory,names[0]));const restored=(await w.request('task',{id:row.id}) as {data:{completed:boolean;progressPercent:number;entries:{durationSeconds:number}[];customValues:unknown}}).data;
  expect(restored).toMatchObject({completed:false,progressPercent:0,entries:[{durationSeconds:0}],customValues:{[field.id]:['高','低']}});
  expect((await w.request('comments',{id:row.id}) as {data:{body:string}[]}).data[0].body).toBe('私人评论');
 }finally{await w.close();await rm(directory,{recursive:true,force:true});}
},30000);
