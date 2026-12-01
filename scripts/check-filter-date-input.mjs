import { _electron as electron, expect } from '@playwright/test';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';

// Isolated renderer check: imports the actual production component and CSS;
// no API, mock business records, or changes to the user's documents.
const root = resolve('.local/filter-date-input-' + randomUUID());
await mkdir(root, {recursive:true});
await writeFile(resolve(root,'index.html'), `<html><head><meta charset="UTF-8"></head><body><div id="root"></div><script type="module">
import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {FolderDateFilter} from '/apps/desktop/src/renderer/features/views/FolderDateFilter.tsx';
import '/apps/desktop/src/renderer/styles.css';
function Test(){const[value,setValue]=useState({start:null,end:null,relativeDate:null});return React.createElement('div',{style:{padding:60,display:'flex',justifyContent:'flex-end'}},React.createElement(FolderDateFilter,{value,onChange:setValue,currentDate:'2026-12-01'}),React.createElement('output',{'data-testid':'range'},JSON.stringify(value)));}
createRoot(document.getElementById('root')).render(React.createElement(Test));
</script></body></html>`);
const server = await createServer({configFile:false,plugins:[react()],root:resolve('.'),cacheDir:resolve(root,'vite-cache'),optimizeDeps:{noDiscovery:true,include:['react','react/jsx-runtime','react-dom/client','@radix-ui/react-popover','@radix-ui/react-dialog','date-fns','date-fns-tz','lucide-react']},server:{host:'127.0.0.1',port:0,watch:{ignored:['**/.local/**/profile/**','**/.local/**/vite-cache/**','**/apps/desktop/out/**']}}});
await server.listen();
const port=server.httpServer.address().port,url=`http://127.0.0.1:${port}/${root.slice(resolve('.').length+1).replaceAll('\\','/')}/index.html`;
await writeFile(resolve(root,'main.cjs'), `const{app,BrowserWindow}=require('electron');app.setPath('userData',${JSON.stringify(resolve(root,'profile'))});app.whenReady().then(()=>{globalThis.qaWindow=new BrowserWindow({width:800,height:700,show:true});globalThis.qaWindow.loadURL(${JSON.stringify(url)});});`);
let app;
try {
 app=await electron.launch({args:[resolve(root,'main.cjs')]});const page=await app.firstWindow();page.setDefaultTimeout(15000);page.on('pageerror',error=>console.error(error.message));
 await page.getByRole('button',{name:'筛选文档',exact:true}).click();
 const card=page.getByRole('dialog',{name:'文档日期筛选',exact:true});await expect(card).toBeVisible();
 await expect(card.locator('input,select')).toHaveCount(0);
 await expect(card.getByText('相对于今天',{exact:true})).toHaveCount(0);
 await expect(card.getByText('文档日期',{exact:true})).toHaveCount(0);
 await card.getByRole('button',{name:'筛选上个月',exact:true}).click();
 const day=date=>card.getByRole('button',{name:date,exact:true});
 const state=async()=>JSON.parse(await page.getByTestId('range').innerText());
 await day('2026-11-17').click();await day('2026-11-21').hover();
 expect((await state()).start).toBeNull();await expect(day('2026-11-20')).toHaveClass(/in-range/);
 await day('2026-12-01').click();expect(await state()).toEqual({start:'2026-11-17',end:'2026-12-01'});
 expect(await day('2026-11-17').locator('.folder-calendar-day').evaluate(el=>getComputedStyle(el).backgroundColor)).toBe('rgb(221, 214, 254)');
 const continuity=await day('2026-11-18').evaluate(el=>{const next=el.nextElementSibling;return {right:el.getBoundingClientRect().right,left:next.getBoundingClientRect().left,fill:getComputedStyle(el,'::before').backgroundColor,nextFill:getComputedStyle(next,'::before').backgroundColor};});
 expect(Math.abs(continuity.right-continuity.left)).toBeLessThan(1);expect(continuity.fill).toBe('rgb(245, 243, 255)');expect(continuity.nextFill).toBe(continuity.fill);
 if(process.env.A_CAPTURE_RANGE_SCREENSHOT){await page.waitForTimeout(200);await page.screenshot({path:process.env.A_CAPTURE_RANGE_SCREENSHOT});}
 await day('2026-11-30').click();await day('2026-11-20').click();expect(await state()).toEqual({start:'2026-11-20',end:'2026-11-30'});
 await day('2026-11-20').click();await day('2026-11-20').click();expect(await state()).toEqual({start:'2026-11-20',end:'2026-11-20'});
 await card.getByRole('button',{name:'筛选下个月',exact:true}).click();await day('2026-12-31').click();
 await card.getByRole('button',{name:'筛选下个月',exact:true}).click();await day('2027-01-02').click();expect(await state()).toEqual({start:'2026-12-31',end:'2027-01-02'});
 await page.keyboard.press('Escape');await expect(card).toBeHidden();
 await page.getByRole('button',{name:'筛选文档',exact:true}).click();await day('2026-12-25').click();await page.keyboard.press('Escape');
 await page.getByRole('button',{name:'筛选文档',exact:true}).click();expect(await state()).toEqual({start:'2026-12-31',end:'2027-01-02'});
 await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(520,700));
 const narrow=await card.boundingBox();expect(narrow.x).toBeGreaterThanOrEqual(0);expect(narrow.x+narrow.width).toBeLessThanOrEqual(await page.evaluate(()=>innerWidth));
 await card.getByRole('button',{name:'清除筛选',exact:true}).click();expect(await state()).toEqual({start:null,end:null});
 console.log('PASS: calendar-only filter; no fields or relative option; #F5F3FF continuous fill; preview, reverse/same-day/cross-year, cancellation, narrow window, clear');
} finally {if(app)await app.close();await server.close();const workspace=resolve('.')+'\\';if(!root.startsWith(workspace)||!root.startsWith(resolve('.local')+'\\filter-date-input-'))throw Error('Unsafe QA cleanup path');await rm(root,{recursive:true,force:true});}
