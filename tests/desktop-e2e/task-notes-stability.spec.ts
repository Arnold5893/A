import {test,expect} from '@playwright/test';
import {launchApp} from './launch';
import {randomUUID} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {today} from '../../packages/date/index.js';
import {openLocalWorkspace} from './auth';
test('事项说明输入和自动保存期间不改变编辑框高度',async()=>{
 const dir=resolve(`.local/notes-stable-${randomUUID()}`);await mkdir(dir,{recursive:true});await writeFile(resolve(dir,'config.json'),JSON.stringify({serverUrl:'http://localhost:3101'}));
 const app=await launchApp({userData:dir});
 try{
  const page=await app.firstWindow();await openLocalWorkspace(page);await expect(page.getByLabel('文档标题')).toBeVisible();
  const id=await page.evaluate(async day=>(await window.aDesktop!.request<{data:{id:string}}>('createTask',{title:'布局验收',recordDate:day,directRecords:true})).data.id,today('Asia/Shanghai'));
  const openDetail=async()=>{
   await page.getByRole('button',{name:'总记录',exact:true}).first().click();await page.getByRole('button',{name:'筛选',exact:true}).click();await page.getByRole('button',{name:'全部',exact:true}).click();
   const row=page.locator(`[data-record-row="${id}"]`);await row.hover();await row.getByRole('button',{name:'打开事项详情',exact:true}).click();
   return page.getByRole('dialog',{name:'事项详情',exact:true});
  };
  let dialog=await openDetail();const notes=dialog.getByRole('textbox',{name:'反思与记录',exact:true});
  const initialHeight=(await dialog.locator('.task-notes').boundingBox())!.height;
  await notes.evaluate(element=>{const box=element.closest<HTMLElement>('.task-notes')!;const samples=[box.getBoundingClientRect().height];const states:string[]=[];const observer=new MutationObserver(()=>{samples.push(box.getBoundingClientRect().height);states.push(box.querySelector('.task-notes-status')?.textContent??'');box.dataset.layoutSamples=JSON.stringify({samples,states});});observer.observe(box,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['class','data-error']});});
  const read=()=>page.evaluate(async id=>(await window.aDesktop!.request<{data:{reflection:string|null}}>('task',{id})).data.reflection,id);
  for(const text of ['一','一二','一二三']){await notes.fill(text);await expect.poll(read).toBe(text);}
  await expect(dialog.locator('.task-notes-status')).toHaveText('');
  const measurements=await dialog.locator('.task-notes').evaluate(element=>JSON.parse((element as HTMLElement).dataset.layoutSamples!) as {samples:number[];states:string[]});
  expect(measurements.states).toContain('保存中…');expect(Math.max(...measurements.samples)-Math.min(...measurements.samples)).toBeLessThanOrEqual(1);
  await notes.press('End');await notes.press('Shift+Enter');await notes.pressSequentially('第二行');await notes.press('Enter');await notes.pressSequentially('第三行');await expect.poll(async()=>(await dialog.locator('.task-notes').boundingBox())!.height).toBeGreaterThan(initialHeight+10);await notes.fill('一二三');await expect.poll(read).toBe('一二三');
  await page.reload();dialog=await openDetail();await expect(dialog.getByRole('textbox',{name:'反思与记录',exact:true})).toHaveText('一二三');
 }finally{await app.close();}
});
