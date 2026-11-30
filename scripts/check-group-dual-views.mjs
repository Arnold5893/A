import { _electron as electron, expect } from '@playwright/test';
import { resolve } from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
const profile=resolve('.local/group-dual-'+randomUUID());
if(process.env.A_TEST_SERVER){await mkdir(profile,{recursive:true});await writeFile(resolve(profile,'config.json'),JSON.stringify({serverUrl:process.env.A_TEST_SERVER}));}
const launch=()=>electron.launch({args:[resolve('apps/desktop')],env:{...process.env,A_USER_DATA:profile}});
let app=await launch();
try{
 let page=await app.firstWindow();await expect(page.getByLabel('事项名称')).toHaveCount(3,{timeout:30000});
 const request=(operation,input)=>page.evaluate(async({operation,input})=>(await window.aDesktop.request(operation,input)).data,{operation,input});
 const date=await page.locator('.today-date-control .date-trigger').innerText();const id=(await request('resolveToday',{date})).documentId;
 let doc=await request('document',{id});const groupId=doc.groups[0].id,first=doc.tasks[0].id;
 await request('updateTask',{id:first,expectedVersion:doc.tasks[0].version,title:'第一事项',estimatedMinutes:25,progressPercent:37,tags:['真实标签'],reflection:'保留反思'});
 await request('addTime',{id:first,durationSeconds:600,note:'第一段'});await request('addTime',{id:first,durationSeconds:300,note:'第二段'});
 doc=await request('document',{id});const secondId=randomUUID();const content=structuredClone(doc.content);content.content.splice(content.content.length-1,0,{type:'recordGroup',attrs:{nodeId:randomUUID(),groupId:secondId,presentation:'todo'},content:[]});
 await request('saveDocument',{id,content,schemaVersion:1,expectedVersion:doc.version,clientMutationId:randomUUID()});doc=await request('document',{id});
 await request('createTask',{id:randomUUID(),nodeId:randomUUID(),documentId:id,groupId:secondId,title:'另一个组的事项',expectedDocumentVersion:doc.version});
 await request('documentSettings',{id,groups:[{id:groupId,calendarEnabled:false,recordsEnabled:true},{id:secondId,calendarEnabled:true,recordsEnabled:false}]});
 const boot=await request('bootstrap');const other=await request('createNode',{kind:'document',parentId:boot.settings.dailyPlanFolderId,title:'其他文档仍引用',useFolderTemplate:false});const otherDoc=await request('document',{id:other.id});
 await request('saveDocument',{id:other.id,expectedVersion:otherDoc.version,schemaVersion:1,clientMutationId:randomUUID(),content:{type:'doc',content:[{type:'recordGroup',attrs:{nodeId:randomUUID(),groupId:randomUUID()},content:[{type:'taskReference',attrs:{nodeId:randomUUID(),taskId:first}}]},{type:'paragraph'}]}});
 const membership=async()=>({calendar:(await request('calendar')).map(t=>t.id).sort(),records:(await request('records')).map(t=>t.id).sort(),groups:(await request('document',{id})).groups.map(g=>({id:g.id,calendar:g.calendarEnabled,records:g.recordsEnabled})).sort((a,b)=>a.id.localeCompare(b.id))});
 const before=await membership();doc=await request('document',{id});const ids=doc.groups.find(g=>g.id===groupId).taskIds??doc.content.content.find(n=>n.type==='recordGroup').content.map(n=>n.attrs.taskId);
 await page.reload();const group=()=>page.locator(`[data-group-id="${groupId}"]`),second=()=>page.locator(`[data-group-id="${secondId}"]`);await expect(group().locator('.task-title')).toHaveCount(3);await expect(second().locator('.task-title')).toHaveCount(1);
 await group().getByRole('button',{name:'切换为表格',exact:true}).click();const table=()=>group().locator('.group-task-table');await expect(table().locator('tbody tr')).toHaveCount(3);await expect(second().locator('.task-title')).toHaveCount(1);
 expect(await table().locator('tbody tr').evaluateAll(rows=>rows.map(row=>row.dataset.recordRow))).toEqual(ids);
 const row=()=>table().locator(`[data-record-row="${first}"]`);const input=()=>row().getByRole('textbox',{name:'计划 / 事项',exact:true});await input().fill('表格实时改名');await expect.poll(async()=>(await request('task',{id:first})).title).toBe('表格实时改名');await expect(input()).toBeFocused();
 await row().getByRole('checkbox').click();expect((await request('task',{id:first})).progressPercent).toBe(37);
 const show=async(name)=>{await table().getByRole('button',{name:'在右侧新增列',exact:true}).click();await page.locator('.context-card').getByRole('button',{name,exact:true}).click();};
 for(const name of ['标签','进度','反思与记录'])await show(name);
 await row().getByRole('textbox',{name:'标签',exact:true}).fill('真实标签, 新标签');await row().getByRole('textbox',{name:'反思与记录',exact:true}).fill('表格反思');await row().getByRole('spinbutton',{name:'进度',exact:true}).fill('42');
 await group().getByRole('button',{name:'切换为待办列表',exact:true}).click();await expect(group().locator('.task-title').first()).toHaveValue('表格实时改名');
 await expect.poll(async()=>(await request('task',{id:first})).progressPercent).toBe(42);let task=await request('task',{id:first});expect(task.actualSeconds).toBe(900);expect(task.timeEntryCount).toBe(2);expect(task.reflection).toBe('表格反思');expect(task.tags.map(t=>t.name)).toEqual(expect.arrayContaining(['真实标签','新标签']));
 expect(await membership()).toEqual(before);
 if(process.env.A_CAPTURE_SCREENSHOT)await page.screenshot({path:process.env.A_CAPTURE_SCREENSHOT});
 await group().locator('.task-title').first().fill('列表修改后立即切换');await group().getByRole('button',{name:'切换为表格',exact:true}).click();await expect(input()).toHaveValue('列表修改后立即切换');
 const handle=await table().locator('tbody tr').last().locator('.row-drag').boundingBox(),target=await table().locator('tbody tr').first().boundingBox();await page.mouse.move(handle.x+handle.width/2,handle.y+handle.height/2);await page.mouse.down();await page.mouse.move(handle.x+handle.width/2,target.y+target.height/2,{steps:12});await page.mouse.up();
 // dnd-kit retains its document click suppressor for 50ms after pointer release.
 await page.waitForTimeout(80);
 const ordered=await table().locator('tbody tr').evaluateAll(rows=>rows.map(row=>row.dataset.recordRow));expect(ordered[0]).toBe(ids.at(-1));await group().getByRole('button',{name:'切换为待办列表',exact:true}).click();await expect(group().getByRole('button',{name:'切换为表格',exact:true})).toBeVisible();expect(await group().locator('.task-reference').evaluateAll(rows=>rows.map(row=>row.dataset.taskId))).toEqual(ordered);
 await group().getByRole('button',{name:'切换为表格',exact:true}).click();await input().click({button:'right'});await page.getByRole('button',{name:'删除当前组引用',exact:true}).click();await expect(table().locator('tbody tr')).toHaveCount(2);expect((await request('document',{id:other.id})).tasks.some(t=>t.id===first)).toBe(true);await page.keyboard.press('Control+z');await expect(table().locator('tbody tr')).toHaveCount(3);
 await table().getByRole('button',{name:'在下方新增行',exact:true}).click();await expect(table().locator('tbody tr')).toHaveCount(4);const newInput=table().locator('tbody tr').last().locator('.title-cell input');await newInput.fill('表格新增中文');await newInput.dispatchEvent('compositionstart',{data:''});await page.keyboard.insertText('候选');await newInput.dispatchEvent('keydown',{key:'Enter',code:'Enter',keyCode:229,isComposing:true});await expect(table().locator('tbody tr')).toHaveCount(4);await newInput.dispatchEvent('compositionend',{data:'候选'});await newInput.press('Enter');await expect(table().locator('tbody tr')).toHaveCount(5);await table().locator('tbody tr').last().locator('.title-cell input').press('Enter');await expect(table().locator('tbody tr')).toHaveCount(4);
 await page.keyboard.press('Control+s');await expect(page.getByText('已保存',{exact:true})).toBeVisible();await app.close();app=await launch();page=await app.firstWindow();await expect(group().locator('.group-task-table tbody tr')).toHaveCount(4,{timeout:30000});await expect(second().locator('.task-title')).toHaveCount(1);
 expect((await request('task',{id:first})).actualSeconds).toBe(900);expect((await request('document',{id})).groups.find(g=>g.id===groupId).calendarEnabled).toBe(false);
 const finalDoc=await request('document',{id});const added=finalDoc.tasks.find(t=>t.title==='表格新增中文候选');expect(added.directCalendar).toBe(false);expect(added.directRecords).toBe(false);expect((await request('calendar')).some(t=>t.id===added.id)).toBe(false);expect((await request('records')).some(t=>t.id===added.id)).toBe(true);
 console.log('PASS: shared task table, same IDs/order/group scope, live focus retained, tags/progress/reflection/segments preserved, no connection changes on toggle, group-only delete+undo, row drag, Enter/empty Enter, restart');
}finally{await app.close();}
