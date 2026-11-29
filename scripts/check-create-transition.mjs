import { _electron as electron, expect } from '@playwright/test';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
const app=await electron.launch({args:[resolve('apps/desktop')],env:{...process.env,A_USER_DATA:resolve('.local/create-transition-'+randomUUID())}});
try{
 const page=await app.firstWindow();
 await expect(page.getByRole('button',{name:'Today',exact:true})).toBeVisible({timeout:30000});
 await page.locator('.file-tree .tree-label').filter({hasText:'文档'}).first().click();
 await expect(page.locator('.folder-page')).toBeVisible();
 await app.evaluate(()=>{const original=globalThis.fetch;globalThis.fetch=async(...args)=>{if(/\/api\/v1\/documents\/[^/]+$/.test(String(args[0])))await new Promise(resolve=>setTimeout(resolve,450));return original(...args);};});
 await page.evaluate(()=>{
  window.__createFrames=[];window.__samplingCreate=true;
  const sample=()=>{if(!window.__samplingCreate)return;const canvas=document.querySelector('.canvas');const state=canvas?.querySelector('.skeleton,.load-state')?'loading':canvas?.querySelector('.document-page')?'document':canvas?.querySelector('.folder-page')?'folder':'empty';if(window.__createFrames.at(-1)!==state)window.__createFrames.push(state);requestAnimationFrame(sample);};sample();
 });
 await page.locator('.gallery-new').click();
 await expect(page.getByLabel('文档正文')).toBeVisible({timeout:15000});
 const frames=await page.evaluate(()=>{window.__samplingCreate=false;return window.__createFrames});
 console.log('Rendered create transition:',frames.join(' -> '));
 if(frames.includes('loading')||frames.includes('empty'))throw new Error('New document flashes an intermediate loading/empty page');
 console.log('PASS: folder remains stable until document is ready, then switches directly to editable content');
}finally{await app.close()}
