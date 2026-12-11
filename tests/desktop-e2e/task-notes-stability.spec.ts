import {test,expect,_electron as electron} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {today} from '../../packages/date/index.js';
import {openLocalWorkspace} from './auth';
test('本次属性说明输入和自动保存期间不改变编辑框高度',async()=>{

 const dir=resolve(`.local/notes-stable-${randomUUID()}`);await mkdir(dir,{recursive:true});await writeFile(resolve(dir,'config.json'),JSON.stringify({serverUrl:'http://localhost:3101'}));
 const app=await electron.launch({args:[resolve('apps/desktop')],env:{...process.env,A_USER_DATA:dir}});
 try{
  const page=await app.firstWindow();await openLocalWorkspace(page);await expect(page.getByLabel('文档标题')).toBeVisible();
  const id=await page.evaluate(async day=>(await window.aDesktop!.request<{data:{id:string}}>('createTask',{title:'布局验收',recordDate:day,directRecords:true})).data.id,today('Asia/Shanghai'));await page.reload();
  const row=page.locator(`[data-task-id="${id}"]`);await row.locator('textarea').click({button:'right'});await page.getByRole('button',{name:'编辑本次属性',exact:true}).click();const notes=row.getByRole('textbox',{name:'事项说明',exact:true});
  const initialHeight=(await row.locator('.task-notes').boundingBox())!.height;expect(initialHeight).toBeLessThanOrEqual(42);
  await notes.evaluate(element=>{const box=element.closest<HTMLElement>('.task-notes')!;const samples=[box.getBoundingClientRect().height];const states:string[]=[];const observer=new MutationObserver(()=>{samples.push(box.getBoundingClientRect().height);states.push(box.querySelector('.task-notes-status')?.textContent??'');box.dataset.layoutSamples=JSON.stringify({samples,states});});observer.observe(box,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['class','data-error']});});
  const read=()=>page.evaluate(async id=>(await window.aDesktop!.request<{data:{reflection:string|null}}>('task',{id})).data.reflection,id);
  for(const text of ['一','一二','一二三']){await notes.fill(text);await expect.poll(read).toBe(text);}
  await expect(row.locator('.task-notes-status')).toHaveText('');
  const measurements=await row.locator('.task-notes').evaluate(element=>JSON.parse((element as HTMLElement).dataset.layoutSamples!) as {samples:number[];states:string[]});
  expect(measurements.states).toContain('保存中…');expect(Math.max(...measurements.samples)-Math.min(...measurements.samples)).toBeLessThanOrEqual(1);
  await notes.press('End');await notes.press('Shift+Enter');await notes.pressSequentially('第二行');expect((await row.locator('.task-notes').boundingBox())!.height).toBeGreaterThan(initialHeight+10);await notes.fill('一二三');await expect.poll(read).toBe('一二三');
  await page.reload();await row.locator('textarea').click({button:'right'});await page.getByRole('button',{name:'编辑本次属性',exact:true}).click();await expect(row.getByRole('textbox',{name:'事项说明',exact:true})).toHaveText('一二三');
 }finally{await app.close();}
});
