import { _electron as electron, expect } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
const profile=resolve('.local/todo-alignment-'+randomUUID());await mkdir(profile,{recursive:true});await writeFile(resolve(profile,'config.json'),JSON.stringify({serverUrl:process.env.A_TEST_SERVER||'http://localhost:3111'}));
const app=await electron.launch({args:[resolve('apps/desktop')],env:{...process.env,A_USER_DATA:profile}});
try{
 const page=await app.firstWindow();await expect(page.getByLabel('文档标题',{exact:true})).toBeVisible({timeout:30000});
 const request=(operation,input)=>page.evaluate(async({operation,input})=>(await window.aDesktop.request(operation,input)).data,{operation,input});
 const date=await page.locator('.today-date-control .date-trigger').innerText(),{documentId}=await request('resolveToday',{date}),doc=await request('document',{id:documentId});
 const content=structuredClone(doc.content);const item=(text,extra=[])=>({type:'taskItem',attrs:{nodeId:randomUUID(),checked:false},content:[{type:'paragraph',content:[{type:'text',text}]},...extra]});
 content.content.push({type:'taskList',attrs:{nodeId:randomUUID()},content:[item('记录'),item('多行待办的第一行', [{type:'paragraph',content:[{type:'text',text:'这是下一段内容'}]}]),item('父级待办',[{type:'taskList',attrs:{nodeId:randomUUID()},content:[item('嵌套待办')]}])]}, {type:'paragraph'});
 await request('saveDocument',{id:documentId,content,schemaVersion:1,expectedVersion:doc.version,clientMutationId:randomUUID()});await page.reload();await expect(page.locator('li[data-type="taskItem"]')).toHaveCount(4);
 const measure=()=>page.locator('li[data-type="taskItem"]').evaluateAll(items=>items.map(item=>{const check=item.querySelector('input[type=checkbox]'),p=item.querySelector('p');const range=document.createRange();range.selectNodeContents(p);const text=range.getClientRects()[0],box=check.getBoundingClientRect();return{title:p.textContent,delta:(box.top+box.height/2)-(text.top+text.height/2)};}));
 const first=await measure();for(const item of first)if(Math.abs(item.delta)>2)throw Error('Checkbox/text misalignment: '+JSON.stringify(first));
 const structured=await page.locator('.task-reference').evaluateAll(rows=>rows.map(row=>{const c=row.querySelector('input[type=checkbox]').getBoundingClientRect(),t=row.querySelector('.task-title').getBoundingClientRect();return Math.abs(c.top+c.height/2-t.top-t.height/2);}));for(const delta of structured)expect(delta).toBeLessThan(1);
 await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(800,700));for(const item of await measure())expect(Math.abs(item.delta)).toBeLessThanOrEqual(2);
 await page.getByRole('checkbox',{name:'完成 记录',exact:true}).check();await expect(page.getByRole('checkbox',{name:'完成 记录',exact:true})).toBeChecked();
 if(process.env.A_CAPTURE_SCREENSHOT)await page.screenshot({path:process.env.A_CAPTURE_SCREENSHOT});
 console.log('PASS: Chinese single-line, multiline and nested todos align to first line; structured todos stay centered; narrow window and checkbox interaction',JSON.stringify(first));
}finally{await app.close();}
