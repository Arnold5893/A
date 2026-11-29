import { chromium } from '@playwright/test';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({viewport:{width:1440,height:1000}});
const errors = [];
page.on('pageerror', error => errors.push(error.message));
await page.goto(pathToFileURL(path.resolve('A_完整交互原型_v1.html')).href);
await page.getByRole('button',{name:'原型导航',exact:true}).click();
await page.getByRole('button',{name:'月 / 周 / 日日历',exact:true}).click();
await page.getByRole('button',{name:'周',exact:true}).click();
await page.getByRole('button',{name:'日',exact:true}).click();
await page.getByRole('button',{name:'月',exact:true}).click();
await page.screenshot({path:'docs/screenshots/prototype-calendar.png',fullPage:true});
await page.evaluate(()=>go('folder','docs'));
const heights=await page.locator('.gallery-card').evaluateAll(elements=>elements.map(e=>e.getBoundingClientRect().height));
if(new Set(heights).size!==1)throw new Error('Gallery height mismatch');
await page.screenshot({path:'docs/screenshots/prototype-gallery.png',fullPage:true});
await page.evaluate(()=>go('today'));
await page.getByRole('button',{name:'插入内容',exact:true}).click();
await page.getByRole('button',{name:'＋ 二栏',exact:true}).click();
await page.locator('.columns [contenteditable]').first().fill('左栏示例');
await page.screenshot({path:'docs/screenshots/prototype-editor.png',fullPage:true});
for(const route of ['records','analytics','habits','trash','login']) {
  await page.evaluate(route=>go(route),route);
}
await page.evaluate(()=>go('today'));
for(const method of ['settingsDialog','shareDialog','importDialog','searchDialog','templateDialog','connections','documentMenu']) {
  await page.evaluate(method=>window[method](),method);
  await page.getByRole('dialog').waitFor();
  await page.evaluate(()=>closeModal());
}
await page.evaluate(()=>taskDetail('t4'));
await page.locator('.drawer .detail-title').waitFor();
if(errors.length)throw new Error(errors.join('\n'));
console.log('Prototype passed: calendar modes, equal gallery heights, insertion, editable columns, all routes and key dialogs.');
await browser.close();
