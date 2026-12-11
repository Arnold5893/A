import { _electron as electron, expect } from '@playwright/test';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
const app=await electron.launch({args:[resolve('apps/desktop')],env:{...process.env,A_USER_DATA:resolve('.local/record-header-'+randomUUID())}});
try{
 const page=await app.firstWindow();await page.getByRole('button',{name:'总记录',exact:true}).click({timeout:30000});await expect(page.locator('.record-table')).toBeVisible();
 await expect(page.locator('.table-heading .icon-button')).toHaveCount(0);
 await page.getByRole('button',{name:'计划时长列菜单',exact:true}).click();await expect(page.getByLabel('列名称',{exact:true})).toHaveValue('计划时长');await expect(page.getByRole('button',{name:'隐藏',exact:true})).toBeVisible();await page.keyboard.press('Escape');await expect(page.getByLabel('列名称',{exact:true})).toHaveCount(0);
 for(const name of ['搜索记录','排序','筛选','表格菜单']){
  const button=page.getByRole('button',{name,exact:true});await button.hover();const tip=page.getByRole('tooltip');await expect(tip).toHaveText(name);const a=await button.boundingBox(),b=await tip.boundingBox();
  if(Math.abs(a.x+a.width/2-b.x-b.width/2)>2||b.y+b.height>a.y||Math.abs(a.y-b.y-b.height-8)>2)throw new Error('Tooltip not directly above '+name+JSON.stringify({a,b}));
 }
 await page.screenshot({path:'.local/notes/screenshots/records-header-tooltip-top.png'});
 console.log('PASS: column header click opens existing menu without ellipsis; every records toolbar tooltip is centered 8px above its button');
}finally{await app.close();}
