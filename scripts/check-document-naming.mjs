import { _electron as electron, expect } from '@playwright/test';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
const app=await electron.launch({args:[resolve('apps/desktop')],env:{...process.env,A_USER_DATA:resolve('.local/document-naming-'+randomUUID())}});
try{
 const page=await app.firstWindow();const title=page.getByLabel('文档标题',{exact:true});await expect(title).toBeVisible({timeout:30000});const todayTitle=await title.inputValue();
 const request=(operation,input)=>page.evaluate(async({operation,input})=>(await window.aDesktop.request(operation,input)).data,{operation,input});
 const b=await request('bootstrap');const folder=b.nodes.find(n=>n.id===b.settings.dailyPlanFolderId);const today=b.nodes.find(n=>n.title===todayTitle);
 const row=page.locator('[data-node-id="'+folder.id+'"]');
 await row.click({button:'right'});await page.getByRole('button',{name:'文件名默认前缀',exact:true}).hover();await page.getByRole('button',{name:'日期',exact:true}).click();await page.keyboard.press('Escape');await expect(page.locator('.context-card')).toHaveCount(0);
 const createdIds=[];
 const check=async()=>{await expect(title).toHaveValue(/^\d{4}-\d{2}-\d{2}$/);const nodes=(await request('bootstrap')).nodes;const created=nodes.filter(n=>n.parentId===folder.id&&n.title===expectedDate).filter(n=>!createdIds.includes(n.id));if(created.length!==1)throw new Error('Each create must have a distinct document identity');createdIds.push(created[0].id);};
 // Read the expected date from the user's actual Today title, never from the host timezone.
 const expectedDate=todayTitle.slice(0,10);
 await row.click({button:'right'});await page.locator('.context-card').getByRole('button',{name:'新建文档',exact:true}).click();await check();
 await title.fill('手动命名 · 未命名');await title.press('Tab');await expect.poll(async()=>(await request('bootstrap')).nodes.find(n=>n.id===createdIds[0]).title).toBe('手动命名 · 未命名');
 const back=async()=>{await page.locator('.breadcrumbs').getByRole('button',{name:folder.title,exact:true}).click();await expect(page.locator('.folder-page')).toBeVisible();};
 await back();await page.locator('.folder-list-item.new').click();await check();
 await back();await page.locator('.folder-page').getByRole('button',{name:'新建',exact:true}).click();await page.getByRole('button',{name:'新建文档',exact:true}).click();await check();
 await back();await page.getByRole('button',{name:'列表',exact:true}).click();await page.getByRole('button',{name:'+ 新文档',exact:true}).click();await check();
 await page.screenshot({path:'.local/notes/screenshots/date-only-document-name.png'});
 await page.getByRole('button',{name:'Today',exact:true}).click();await expect(title).toHaveValue(todayTitle);
 const after=await request('bootstrap');if(after.nodes.find(n=>n.id===today.id)?.title!==todayTitle)throw new Error('Manual documents changed Today');if(after.nodes.find(n=>n.id===createdIds[0])?.title!=='手动命名 · 未命名')throw new Error('Explicit title was overwritten');
 console.log('PASS: date-only naming from folder context, gallery, blank toolbar and list; distinct IDs, explicit rename and Today kept');
}finally{await app.close();}
