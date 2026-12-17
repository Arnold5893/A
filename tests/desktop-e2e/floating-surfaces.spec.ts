import {test,expect, type Locator} from '@playwright/test';
import {launchApp} from './launch';
import {randomUUID} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {today} from '../../packages/date/index.js';
import {openLocalWorkspace} from './auth';
test('菜单、卡片和大弹窗统一略暗白底，排序菜单紧凑且深色主题适配',async()=>{

 const dir=resolve(`.local/floating-${randomUUID()}`);await mkdir(dir,{recursive:true});await writeFile(resolve(dir,'config.json'),JSON.stringify({serverUrl:'http://localhost:3101'}));const app=await launchApp({userData:dir});
 const white=async(locator:Locator)=>{await expect(locator).toBeVisible();await expect(locator).toHaveCSS('background-color','rgb(253, 253, 253)');};
 try{
  const page=await app.firstWindow();await openLocalWorkspace(page);await expect(page.getByLabel('文档标题')).toBeVisible();
  const folder=page.locator('.file-tree .tree-label').filter({hasText:'每日计划'}).first();await folder.click({button:'right'});await white(page.locator('.context-card'));await page.keyboard.press('Escape');await folder.click();const file=page.locator('.file-tree .tree-label').filter({hasText:today('Asia/Shanghai')}).first();await file.click({button:'right'});await white(page.locator('.context-card'));await page.keyboard.press('Escape');
  await page.locator('.prose-editor>p').last().click({button:'right'});await white(page.locator('.editor-context-menu'));await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'总记录',exact:true}).first().click();await page.getByRole('button',{name:'表格菜单',exact:true}).click();await white(page.locator('.popover.menu').filter({hasText:'导出 CSV'}));await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'排序',exact:true}).click();const sort=page.getByRole('dialog',{name:'排序方式',exact:true});await white(sort);await expect(sort).toHaveCSS('width','220px');await expect(sort.getByLabel('搜索排序属性')).toHaveCSS('height','28px');expect((await sort.boundingBox())!.height).toBeLessThan(360);expect(await sort.locator('.record-sort-options .selected').evaluate(element=>getComputedStyle(element).backgroundColor)).not.toBe('rgb(253, 253, 253)');await sort.screenshot({path:'test-results/compact-record-sort.png'});await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'筛选',exact:true}).click();await white(page.getByRole('dialog',{name:'记录筛选',exact:true}));await page.getByRole('button',{name:'按时间筛选',exact:false}).click();await white(page.getByRole('dialog',{name:'按时间筛选',exact:true}));await page.getByRole('heading',{name:'总记录',exact:true}).click();
  await page.getByRole('button',{name:'表格菜单',exact:true}).click();await page.getByRole('button',{name:'属性是否可见',exact:true}).click();await white(page.getByRole('dialog',{name:'属性是否可见',exact:true}));await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'日历',exact:true}).first().click();await page.getByRole('button',{name:'日历显示选项',exact:true}).click();await white(page.locator('.popover.menu').filter({hasText:'显示方式'}));await page.keyboard.press('Escape');await page.getByRole('button',{name:'查看 '+today('Asia/Shanghai'),exact:true}).click();await white(page.locator('.calendar-day-preview'));await page.getByRole('button',{name:'新增事项',exact:true}).click();const create=page.getByRole('dialog',{name:'新建事项',exact:true});await white(create);await create.getByRole('button',{name:'关闭',exact:true}).click();
  await page.keyboard.press('F1');const settings=page.locator('.settings-modal');await white(settings);await white(settings.locator('.settings-navigation'));await settings.getByRole('button',{name:'界面',exact:true}).click();await settings.getByRole('button',{name:'深色',exact:true}).click();await expect.poll(()=>settings.evaluate(element=>getComputedStyle(element).backgroundColor)).not.toBe('rgb(253, 253, 253)');expect(await settings.evaluate(element=>getComputedStyle(element).backgroundColor)).not.toBe('rgb(255, 255, 255)');
 }finally{await app.close();}
});
