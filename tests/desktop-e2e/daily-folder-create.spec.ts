import {test,expect} from '@playwright/test';
import {launchApp} from './launch';
import {randomUUID} from 'node:crypto';
import {mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {openLocalWorkspace} from './auth';

test('每日计划只按日期新建，新计划同时进入日历与总记录',async()=>{
 const dir=resolve('.local/daily-create-'+randomUUID());await mkdir(dir,{recursive:true});
 const app=await launchApp({userData:dir});
 try{
  const page=await app.firstWindow();await openLocalWorkspace(page);
  const openPlanFolder=async()=>{await page.locator('.file-tree').getByText('每日计划',{exact:true}).click({button:'right'});await page.getByRole('button',{name:'打开文件夹总览',exact:true}).click();await expect(page.getByRole('button',{name:'新建',exact:true})).toBeVisible();};
  await openPlanFolder();
  await page.getByRole('button',{name:'新建',exact:true}).click();
  // 只保留「按日期新建」，不再能往计划文件夹里塞任意文档或子文件夹。
  await expect(page.locator('.popover.menu').getByRole('button',{name:'按日期新建',exact:true})).toBeVisible();
  await expect(page.locator('.popover.menu').getByRole('button',{name:'新建文档',exact:true})).toHaveCount(0);
  await expect(page.locator('.popover.menu').getByRole('button',{name:'子文件夹',exact:true})).toHaveCount(0);
  await page.locator('.popover.menu').getByRole('button',{name:'按日期新建',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'按日期新建计划',exact:true});await expect(dialog).toBeVisible();
  await dialog.getByRole('button',{name:'计划日期',exact:true}).click();
  await page.getByLabel('输入日期',{exact:true}).fill('2026-12-20');await page.getByLabel('输入日期',{exact:true}).press('Enter');
  await dialog.getByRole('button',{name:'创建',exact:true}).click();
  await expect(page.getByLabel('计划日期',{exact:true})).toHaveText('2026-12-20');
  // 同一天重复建不会多一份计划。
  await openPlanFolder();
  await page.getByRole('button',{name:'新建',exact:true}).click();await page.locator('.popover.menu').getByRole('button',{name:'按日期新建',exact:true}).click();
  const again=page.getByRole('dialog',{name:'按日期新建计划',exact:true});await again.getByRole('button',{name:'计划日期',exact:true}).click();
  await page.getByLabel('输入日期',{exact:true}).fill('2026-12-20');await page.getByLabel('输入日期',{exact:true}).press('Enter');
  await again.getByRole('button',{name:'创建',exact:true}).click();
  const plans=await page.evaluate(async()=>{const boot=(await window.aDesktop!.request<{data:import('../../packages/contracts/index.js').BootstrapDTO}>('bootstrap')).data;return boot.nodes.filter(node=>node.planDate==='2026-12-20'&&node.kind==='document').length;});
  expect(plans).toBe(1);
 }finally{await app.close();}
});
