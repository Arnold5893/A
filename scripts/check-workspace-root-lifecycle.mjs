import { _electron as electron, expect } from '@playwright/test';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
const renderer=process.env.A_DEV_URL;
const app=await electron.launch({args:[resolve('apps/desktop')],env:{...process.env,A_USER_DATA:resolve('.local/root-lifecycle-'+randomUUID()),...(renderer?{ELECTRON_RENDERER_URL:renderer}:{})}});
try{
 const page=await app.firstWindow();
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const rootWarnings=[];page.on('console',message=>{if(/already been passed to createRoot|unmounted root/i.test(message.text()))rootWarnings.push(message.text());});
 await expect(page.getByLabel('文档标题',{exact:true})).toBeVisible({timeout:30000});
 const openFolder=async()=>{
  await page.locator('.app').last().locator('.file-tree .tree-label').filter({hasText:'文档'}).first().click();
  await expect(page.locator('.folder-page').last()).toBeVisible();
 };
 await openFolder();
 await expect(page.locator('.format-toolbar')).toHaveCount(0);
 await expect(page.locator('.prose-editor')).toHaveCount(0);
 await expect(page.locator('.app')).toHaveCount(1);
 console.log('PASS: normal document -> folder navigation removes editor controls');
 if(renderer){
  // Re-executing the actual entry module reproduces Vite entry invalidation.
  await app.evaluate(()=>{
   const original=globalThis.fetch;let calls=0;
   globalThis.fetch=async(...args)=>{if(String(args[0]).includes('/api/auth/get-session'))await new Promise(resolve=>setTimeout(resolve,++calls%2?300:30));return original(...args);};
  });
  await page.evaluate(async()=>{const nonce=Date.now();await import('/src.tsx?root-lifecycle='+nonce);await import('/src.tsx?root-lifecycle='+(nonce+1));});
  await page.waitForTimeout(700);
  console.log('Entry replay diagnostics:',await page.locator('.app').count(),'workspaces;',await page.locator('.format-toolbar').count(),'toolbars;',rootWarnings.length,'duplicate-root warnings');
  await openFolder();
  // Also stimulate the old editor if an incorrectly retained root left its toolbar mounted.
  const bold=page.getByRole('button',{name:'粗体',exact:true});
  if(await bold.count())await bold.last().click();
  await expect(page.locator('.app')).toHaveCount(1);
  await expect(page.locator('.format-toolbar')).toHaveCount(0);
  if(rootWarnings.length)throw new Error('Entry re-execution created a second React root: '+rootWarnings.join('\n'));
  console.log('PASS: entry re-execution retains one workspace and no folder formatting toolbar');
 }
 await page.getByRole('button',{name:'Today',exact:true}).click();
 await expect(page.getByLabel('文档标题',{exact:true})).toBeVisible();
 const editor=page.getByLabel('文档正文');
 await editor.press('Control+End');await editor.press('Enter');await editor.pressSequentially('lifecycle content');
 await page.getByRole('button',{name:'粗体',exact:true}).click();
 await page.getByRole('button',{name:'斜体',exact:true}).click();
 await expect(page.locator('.app')).toHaveCount(1);
 await openFolder();
 await expect(page.locator('.format-toolbar')).toHaveCount(0);
 await expect(page.locator('.app')).toHaveCount(1);
 for(let index=0;index<5;index++){
  await page.getByRole('button',{name:'Today',exact:true}).click();
  await expect(page.getByLabel('文档正文')).toBeVisible();
  await page.getByLabel('文档正文').press('Control+End');
  await page.getByLabel('文档正文').press('Enter');
  await page.getByLabel('文档正文').pressSequentially('route-save-'+index);
  await page.getByRole('button',{name:'粗体',exact:true}).click();
  await openFolder();
  await expect(page.locator('.format-toolbar,.prose-editor')).toHaveCount(0);
  await expect(page.locator('.sidebar')).toHaveCount(1);
  await expect(page.locator('.topbar')).toHaveCount(1);
 }
 await page.screenshot({path:'.local/notes/screenshots/workspace-root-folder-fixed.png'});
 if(errors.length)throw new Error(errors.join('\n'));
 console.log('PASS: formatting is document-scoped; five immediate save/format/navigation cycles retain one workspace and no folder editor controls');
}finally{await app.close()}
