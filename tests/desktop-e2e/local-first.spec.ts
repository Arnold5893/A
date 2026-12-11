import {test,expect,_electron as electron} from '@playwright/test';
import {mkdtemp,readFile,readdir} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
test('offline desktop starts without an account, persists records and creates a restorable backup',async()=>{
 const directory=await mkdtemp(resolve('.local/offline-e2e-'));
 const launch=()=>electron.launch({...(process.env.A_TEST_EXECUTABLE?{executablePath:resolve(process.env.A_TEST_EXECUTABLE),args:[]}:{args:[resolve('apps/desktop')]}),env:{...process.env,A_USER_DATA:directory,A_TEST_BACKUP_INTERVAL_MS:'1000'},timeout:30000});
 let app=await launch();
 try{
  let page=await app.firstWindow();page.on('pageerror',e=>console.log('renderer:',e.message));
  await expect(page.getByRole('button',{name:'Today',exact:true})).toBeVisible({timeout:30000});
  await expect(page.getByLabel('邮箱',{exact:true})).toHaveCount(0);
  await app.evaluate(()=>{globalThis.fetch=async()=>{throw new Error('Test: network unavailable');};});await page.context().setOffline(true);
  await page.getByRole('button',{name:'总记录',exact:true}).click();await page.getByRole('button',{name:'新记录',exact:true}).click();
  const records=await page.evaluate(async()=>window.aDesktop!.request<{data:{id:string;title:string;recordDate:string|null}[]}>('records',{limit:200}));
  const blank=records.data.find(t=>!t.title);expect(blank).toBeTruthy();expect(blank!.recordDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  await page.evaluate(async id=>{const task=(await window.aDesktop!.request<{data:{version:number}}>('task',{id})).data;await window.aDesktop!.request('updateTask',{id,expectedVersion:task.version,title:'完全离线的记录'});},blank!.id);
  const backup=await page.evaluate(()=>window.aDesktop!.workspace.status());if(process.env.A_TEST_EXECUTABLE)await page.evaluate(()=>window.aDesktop!.workspace.backup());
  let source='';
  await expect.poll(async()=>{for(const name of await readdir(backup.backupDirectory)){if(!name.endsWith('.sqlite'))continue;const path=join(backup.backupDirectory,name);const db=new DatabaseSync(path,{readOnly:true});try{if(db.prepare('SELECT title FROM Task WHERE title=?').get('完全离线的记录')){source=path;return true;}}finally{db.close();}}return false;},{timeout:10000}).toBe(true);
  const exported=await page.evaluate(()=>window.aDesktop!.request<{data:{format:string;tables:Record<string,unknown[]>}}>('export'));expect(exported.data.format).toBe('A-workspace');expect(exported.data.tables.Task).toEqual(expect.arrayContaining([expect.objectContaining({title:'完全离线的记录'})]));
  await app.close();app=await launch();page=await app.firstWindow();await expect(page.getByRole('button',{name:'Today',exact:true})).toBeVisible();
  const rows=await page.evaluate(()=>window.aDesktop!.request<{data:{title:string}[]}>('records',{limit:200}));expect(rows.data.some(t=>t.title==='完全离线的记录')).toBe(true);
  const identity=JSON.parse(await readFile(join(directory,'publisher-device.json'),'utf8'));expect(identity.id).toBeTruthy();
  await page.evaluate(()=>window.aDesktop!.request('createTask',{title:'恢复前新增，原空间应保留',directRecords:true}));
  const original=(await page.evaluate(()=>window.aDesktop!.workspace.status())).path;
  await app.evaluate(({dialog},path)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[path]});dialog.showMessageBox=async()=>({response:1,checkboxChecked:false});},source);
  await page.keyboard.press('F1');await page.getByRole('button',{name:'工作区',exact:true}).click();await page.getByRole('button',{name:'从备份恢复为新空间',exact:true}).click();
  await expect(page.getByRole('button',{name:'Today',exact:true})).toBeVisible();await expect.poll(async()=>(await page.evaluate(()=>window.aDesktop!.workspace.status())).path).not.toBe(original);
  const recovered=await page.evaluate(()=>window.aDesktop!.request<{data:{title:string}[]}>('records',{limit:200}));expect(recovered.data.some(t=>t.title==='完全离线的记录')).toBe(true);expect(recovered.data.some(t=>t.title==='恢复前新增，原空间应保留')).toBe(false);
  expect((await page.evaluate(()=>window.aDesktop!.workspace.status())).sharingPaused).toBe(true);
  const previous=new DatabaseSync(original,{readOnly:true});try{expect(previous.prepare('SELECT title FROM Task WHERE title=?').get('恢复前新增，原空间应保留')).toBeTruthy();}finally{previous.close();}
 }finally{await app.close();}
});
