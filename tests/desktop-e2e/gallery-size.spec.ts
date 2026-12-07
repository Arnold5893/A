import { test, expect, _electron as electron } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { openEmailLogin } from './auth';
test('画廊保持大卡片与固定字号，窄窗口自动换列',async()=>{
 const email=`delete-${randomUUID()}@example.com`,password='Delete-password-123';
 const registered=await fetch('http://localhost:3101/api/auth/sign-up/email',{method:'POST',headers:{'Content-Type':'application/json',Origin:'http://localhost:3101'},body:JSON.stringify({email,password,name:'删除验收',timezone:'Asia/Shanghai'})});expect(registered.ok).toBe(true);
 const dir=resolve(`.local/delete-e2e-${randomUUID()}`);await mkdir(dir,{recursive:true});await writeFile(resolve(dir,'config.json'),JSON.stringify({serverUrl:'http://localhost:3101'}));
 const app=await electron.launch({args:[resolve('apps/desktop')],env:{...process.env,A_USER_DATA:dir,...(process.env.A_TEST_RENDERER_URL?{ELECTRON_RENDERER_URL:process.env.A_TEST_RENDERER_URL}:{})}});
 try{
  const page=await app.firstWindow();await openEmailLogin(page);await page.getByLabel('邮箱',{exact:true}).fill(email);await page.getByLabel('密码',{exact:true}).fill(password);await page.getByRole('button',{name:'登录',exact:true}).click();await expect(page.getByLabel('事项名称').first()).toBeVisible();
  await page.evaluate(async()=>{const boot=(await window.aDesktop!.request<{data:import('../../packages/contracts/index.js').BootstrapDTO}>('bootstrap',{})).data;const folder=boot.nodes.find(n=>n.kind==='folder'&&n.title==='文档')!;for(let i=0;i<4;i++)await window.aDesktop!.request('createNode',{kind:'document',parentId:folder.id,title:`画廊阅读验证 ${i+1}`});});
  await page.reload();await page.locator('.file-tree .tree-label').filter({hasText:/^文档$/}).click({button:'right'});await page.getByRole('button',{name:'打开文件夹总览',exact:true}).click();await expect(page.locator('.gallery-card')).toHaveCount(4);
  const measurements=[];
  for(const width of [1600,1200,1000,800]){
   await app.evaluate(({BrowserWindow},width)=>BrowserWindow.getAllWindows()[0].setSize(width,900),width);
   const size=await page.locator('.gallery-card').first().evaluate(el=>{const r=el.getBoundingClientRect(),p=el.querySelector('.gallery-preview')!.getBoundingClientRect(),n=document.querySelector('.gallery-new')!.getBoundingClientRect();return {width:r.width,ratio:r.width/r.height,preview:p.height/r.height,newRatio:n.width/n.height,font:getComputedStyle(el.querySelector('.gallery-info strong')!).fontSize,previewFont:getComputedStyle(el.querySelector('.gallery-preview')!).fontSize,columns:getComputedStyle(el.parentElement!).gridTemplateColumns.split(' ').length,overflow:document.documentElement.scrollWidth>innerWidth};});measurements.push(size);await page.screenshot({path:`test-results/gallery-${width}.png`});
  }
  expect(measurements[0].columns).toBeGreaterThan(measurements.at(-1)!.columns);
  for(const size of measurements){expect(size.width).toBeGreaterThanOrEqual(339);expect(size.width).toBeCloseTo(measurements[0].width,0);expect(size.font).toBe('16px');expect(size.previewFont).toBe('14px');expect(size.ratio).toBeCloseTo(1.25,1);expect(size.ratio).toBeCloseTo(measurements[0].ratio,1);expect(size.preview).toBeCloseTo(measurements[0].preview,1);expect(size.newRatio).toBeCloseTo(size.ratio,1);expect(size.overflow).toBe(false);}
 }finally{await app.close();}
});
