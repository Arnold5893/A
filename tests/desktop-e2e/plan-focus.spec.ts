import { test, expect, _electron as electron } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { openEmailLogin } from './auth';

for(const fixture of ['fresh','mixed'] as const)test(`直接点击计划文字：${fixture}`,async()=>{
 const email=`focus-${randomUUID()}@example.com`,password='Focus-password-123';
 const response=await fetch('http://localhost:3101/api/auth/sign-up/email',{method:'POST',headers:{'Content-Type':'application/json',Origin:'http://localhost:3101'},body:JSON.stringify({email,password,name:'点击验收',timezone:'Asia/Shanghai'})});expect(response.ok).toBe(true);
 const dir=resolve(`.local/focus-e2e-${randomUUID()}`);await mkdir(dir,{recursive:true});await writeFile(resolve(dir,'config.json'),JSON.stringify({serverUrl:'http://localhost:3101'}));
 const app=await electron.launch({args:[resolve('apps/desktop')],env:{...process.env,A_USER_DATA:dir,...(process.env.A_TEST_RENDERER_URL?{ELECTRON_RENDERER_URL:process.env.A_TEST_RENDERER_URL}:{})}});
 try{
  const page=await app.firstWindow();await openEmailLogin(page);await page.getByLabel('邮箱',{exact:true}).fill(email);await page.getByLabel('密码',{exact:true}).fill(password);await page.getByRole('button',{name:'登录',exact:true}).click();
  await expect(page.getByLabel('事项名称').first()).toBeVisible();
  if(fixture==='mixed'){
   await page.evaluate(async()=>{
    type Doc=import('../../packages/contracts/index.js').DocumentDTO;type Task=import('../../packages/contracts/index.js').TaskDTO;
    const api=async<T,>(op:import('../../packages/contracts/index.js').Operation,input:Record<string,unknown>={})=>(await window.aDesktop!.request<{data:T}>(op,input)).data;
    const boot=await api<import('../../packages/contracts/index.js').BootstrapDTO>('bootstrap');const id=boot.nodes.find(n=>n.planDate)!.id;let doc=await api<Doc>('document',{id});const habit=doc.tasks.find(t=>t.habitId)!;
    const task=await api<Task>('createTask',{title:'test content',documentId:id,groupId:doc.groups[0].id,expectedDocumentVersion:doc.version});doc=await api<Doc>('document',{id});
    const group=doc.content.content!.find(n=>n.type==='recordGroup')!;const item=group.content!.find(n=>n.attrs?.taskId===task.id)!;group.content=[item,...group.content!.filter(n=>n!==item)];
    doc.content.content!.unshift({type:'paragraph'},{type:'taskList',content:[{type:'taskItem',attrs:{checked:false},content:[{type:'paragraph',content:[{type:'text',text:'test content'}]}]}]},{type:'paragraph'});
    await api('saveDocument',{id,content:doc.content,schemaVersion:1,expectedVersion:doc.version,clientMutationId:crypto.randomUUID()});await api('deleteTask',{id:habit.id});
   });await page.reload();
  }
  const title=page.getByLabel('事项名称').first();await expect(title).toBeVisible();
  await expect.poll(()=>title.evaluate(el=>!!el.closest('[draggable="true"]'))).toBe(false);
  // Reproduce the captured state: another row has a ProseMirror NodeSelection,
  // while the editor itself is unfocused.
  await page.evaluate(()=>{
   const dom=document.querySelector('.prose-editor') as HTMLElement&{editor:import('@tiptap/core').Editor};let selected:number|undefined;
   dom.editor.state.doc.descendants((node,pos)=>{if(node.type.name==='taskReference')selected=pos;});
   if(selected!==undefined)dom.editor.commands.setNodeSelection(selected);dom.blur();
  });
  // A human click includes pointer movement. Test selection before giving the editor focus.
  const initialRect=await title.boundingBox();if(!initialRect)throw Error('Missing initial title bounds');
  await page.mouse.move(initialRect.x+2,initialRect.y+10);await page.mouse.down();await page.mouse.move(initialRect.x+100,initialRect.y+10,{steps:12});await page.mouse.up();
  await expect(title).toBeFocused();await expect.poll(()=>title.evaluate((el:HTMLTextAreaElement)=>el.selectionEnd-el.selectionStart)).toBeGreaterThan(0);
  for(let visit=0;visit<12;visit++){
   await page.getByRole('button',{name:'总记录',exact:true}).first().click();await expect(page.getByRole('table')).toBeVisible();
   await page.getByRole('button',{name:'Today',exact:true}).click();await expect(title).toBeVisible();
   const rect=await title.boundingBox();if(!rect)throw Error('Missing title bounds');
   await page.mouse.click(rect.x+14,rect.y+10);await expect(title).toBeFocused();
  }
  // This must precede ANY click inside the editor or its frame.
  await title.click({position:{x:14,y:10}});await expect(title).toBeFocused();
  await page.keyboard.type('首次点击');await expect(title).toHaveValue(/首次点击/);
  await title.press('Control+Home');await title.press('ArrowUp');
  await page.locator('.node-recordGroup').first().locator('xpath=preceding-sibling::p[1]').click();await page.keyboard.press('ArrowDown');
  await expect(title).toBeFocused();
  await page.keyboard.press('Delete');await expect(page.locator('.record-group')).toHaveCount(1);await expect(page.getByLabel('事项名称')).toHaveCount(3);
  await page.getByLabel('文档菜单').click();await page.keyboard.press('Escape');
  // Start from a selected frame as well as from an unrelated toolbar control.
  await page.locator('.record-group').first().click({position:{x:4,y:4}});
  await title.click({position:{x:14,y:10}});await expect(title).toBeFocused();
  await title.press('Home');await title.press('Shift+End');
  await expect.poll(()=>title.evaluate((el:HTMLTextAreaElement)=>el.selectionEnd-el.selectionStart)).toBeGreaterThan(0);
  await page.keyboard.type('直接点击可编辑');await title.press('Shift+Enter');await page.keyboard.type('第二行');await expect(title).toHaveValue('直接点击可编辑\n第二行');
  await page.getByLabel('文档菜单').click();await page.keyboard.press('Escape');
  await title.click({position:{x:20,y:10}});await expect(title).toBeFocused();
  await title.dblclick({position:{x:22,y:10}});await expect(title).toBeFocused();
  await expect.poll(()=>title.evaluate((el:HTMLTextAreaElement)=>el.selectionEnd-el.selectionStart)).toBeGreaterThan(0);
  const frame=page.locator('.record-group').first();await expect(frame).toHaveCSS('outline-style','none');await expect(frame).toHaveCSS('box-shadow','none');
  await frame.click({button:'right',position:{x:4,y:4}});await expect(page.getByLabel('计划框边框颜色')).toHaveCount(0);await expect(page.getByLabel('边框 HEX')).toHaveCount(0);await page.keyboard.press('Escape');
  await expect(page.locator('.habit-repeat[title]')).toHaveCount(0);
  const existingBox=page.locator('.plan-task-row input[type=checkbox]').first();const blankBox=page.locator('.plan-draft input[type=checkbox]').last();
  expect(Math.abs((await existingBox.boundingBox())!.x-(await blankBox.boundingBox())!.x)).toBeLessThan(1);
  const draft=page.getByLabel('新事项标题').last();await draft.click();await expect(draft).toBeFocused();
  if(fixture==='fresh'){
   const body=page.locator('.prose-editor > p').last();await body.click();await page.keyboard.type('框后正文');
   await page.getByLabel('拖动计划框',{exact:true}).dragTo(body,{targetPosition:{x:80,y:20}});
   await expect(page.locator('.prose-editor > :first-child')).not.toHaveClass(/node-recordGroup/);
   await page.getByLabel('拖动计划框',{exact:true}).dragTo(page.locator('.prose-editor'),{targetPosition:{x:80,y:1}});
   await expect(page.locator('.prose-editor > :first-child')).toHaveClass(/node-recordGroup/);
   await expect(page.locator('.task-reference')).toHaveCount(3);
  }
 }catch(error){const page=app.windows()[0];if(page&&!page.isClosed())await page.screenshot({path:'test-results/plan-focus-failure.png'});throw error;}finally{await app.close();}
});
