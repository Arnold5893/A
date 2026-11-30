import { _electron as electron, expect } from '@playwright/test';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
const profile=resolve('.local/today-history-'+randomUUID());
const launch=()=>electron.launch({args:[resolve('apps/desktop')],env:{...process.env,A_USER_DATA:profile}});
let app=await launch();
try{
 let page=await app.firstWindow();const title=()=>page.getByLabel('文档标题',{exact:true});
 await expect(title()).toBeVisible({timeout:30000});await expect(page.locator('.top-date')).toHaveCount(0);
 const request=(operation,input)=>page.evaluate(async({operation,input})=>(await window.aDesktop.request(operation,input)).data,{operation,input});
 const initial=await request('bootstrap');
 async function removeCurrent(){await page.getByRole('main').getByRole('button',{name:'文档菜单',exact:true}).click();await page.getByRole('button',{name:'移入回收站',exact:true}).click();}
 const originalTitle=await title().inputValue();
 const originalId=initial.nodes.find(n=>n.title===originalTitle).id;
 await removeCurrent();await expect(page.getByRole('heading',{name:'请选择文档',exact:true})).toBeVisible();
 await page.screenshot({path:'docs/screenshots/today-choose-document.png'});
 const count=(await request('bootstrap')).nodes.length;
 await page.reload();await expect(page.getByRole('heading',{name:'请选择文档',exact:true})).toBeVisible();if((await request('bootstrap')).nodes.length!==count)throw new Error('Reload recreated deleted plan');
 await page.getByRole('button',{name:'创建当天 Daily Plan',exact:true}).click();await expect(title()).toBeVisible();
 const after=await request('bootstrap');const newDaily=after.nodes.find(n=>n.parentId===initial.settings.dailyPlanFolderId&&!n.deletedAt);if(newDaily.id===originalId)throw new Error('Deleted document was restored without permission');
 const fixture=await page.evaluate(async()=>{const req=async(op,input)=>(await window.aDesktop.request(op,input)).data;const b=await req('bootstrap');const first=b.nodes.find(n=>n.kind==='folder'&&n.title==='文档'),second=b.nodes.find(n=>n.kind==='folder'&&n.title==='随笔');const a=await req('createNode',{kind:'document',parentId:first.id,title:'Today 上次实际打开'}),x=await req('createNode',{kind:'document',parentId:second.id,title:'Today 已删除历史'}),c=await req('createNode',{kind:'document',parentId:second.id,title:'Today 当前文档'});await req('createNode',{kind:'document',parentId:second.id,title:'最新创建但未在 Today 打开'});return{a:a.id,b:x.id,c:c.id};});
 await page.reload();await expect(title()).toBeVisible();
 const choose=async name=>{await page.getByRole('button',{name:'内容',exact:true}).click();await page.locator('.context-card').getByRole('button',{name,exact:true}).click();await expect(title()).toHaveValue(name);};
 for(const name of ['Today 上次实际打开','Today 已删除历史','Today 当前文档'])await choose(name);
 await request('deleteNode',{id:fixture.b});await removeCurrent();await expect(title()).toHaveValue('Today 上次实际打开');
 await page.reload();await expect(title()).toHaveValue('Today 上次实际打开');
 await request('restoreNode',{id:fixture.c});await page.reload();await expect(title()).toHaveValue('Today 上次实际打开');
 await app.close();app=await launch();page=await app.firstWindow();await expect(title()).toHaveValue('Today 上次实际打开',{timeout:30000});
 await request('deleteNode',{id:fixture.a});await request('permanentlyDeleteNode',{id:fixture.a,confirm:true});await page.reload();await expect(title()).toHaveValue(originalTitle);
 await page.screenshot({path:'docs/screenshots/today-history-fallback.png'});
 console.log('PASS: empty history prompts, no auto recreation on reload, explicit creation keeps trash, cross-folder Today history skips deleted/new-unopened documents, persistent fallback after restart and permanent deletion');
}finally{await app.close();}
