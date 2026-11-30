import { _electron as electron, expect } from '@playwright/test';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
if(!process.env.A_DEV_URL)throw Error('请设置 A_DEV_URL 为已启动的本地 renderer 地址');
const app=await electron.launch({args:[resolve('apps/desktop')],env:{...process.env,A_USER_DATA:resolve('.local/stale-document-'+randomUUID()),ELECTRON_RENDERER_URL:process.env.A_DEV_URL}});
try{
 const page=await app.firstWindow();await expect(page.getByLabel('文档标题',{exact:true})).toBeVisible({timeout:30000});
 const request=(operation,input)=>page.evaluate(async({operation,input})=>(await window.aDesktop.request(operation,input)).data,{operation,input});
 const date=await page.locator('.today-date-control .date-trigger').innerText();const id=(await request('resolveToday',{date})).documentId;const stale=await request('document',{id});
 const body=page.getByLabel('文档正文',{exact:true});await body.locator(':scope > p').last().click();await page.keyboard.type('first save retained');await page.keyboard.press('Control+s');await expect(page.getByText('已保存',{exact:true})).toBeVisible();
 await expect.poll(async()=>JSON.stringify((await request('document',{id})).content)).toContain('first save retained');
 // Replay a late document response into the real renderer cache, after a newer save.
 await page.evaluate(async({id,stale})=>{const resource=performance.getEntriesByType('resource').find(entry=>new URL(entry.name).pathname==='/lib/api.tsx');if(!resource)throw Error('Actual API module resource missing');const {queryClient}=await import(resource.name);queryClient.setQueryData(['document',id],stale);},{id,stale});
 await expect(body).toContainText('first save retained');await body.locator(':scope > p').last().click();await page.keyboard.press('End');await page.keyboard.type(' second save retained');await page.keyboard.press('Control+s');await expect(page.getByText('已保存',{exact:true})).toBeVisible();
 await expect.poll(async()=>JSON.stringify((await request('document',{id})).content)).toContain('first save retained second save retained');await expect(page.locator('.draft-banner.error')).toHaveCount(0);
 console.log('PASS: replaying an older document response cannot roll back content or save version; next edit saves without conflict');
}finally{await app.close();}
