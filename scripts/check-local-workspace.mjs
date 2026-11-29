import { _electron as electron, expect } from '@playwright/test';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
const profile=resolve('.local/local-workspace-'+randomUUID());
const launch=()=>electron.launch({args:[resolve('apps/desktop')],env:{...process.env,A_USER_DATA:profile},timeout:30000});
let first=await launch();
let userId;
try{
  const page=await first.firstWindow();
  await expect(page.getByRole('button',{name:'今天',exact:true})).toBeVisible({timeout:30000});
  await expect(page.getByLabel('文档标题',{exact:true})).toBeVisible();
  userId=await page.evaluate(async()=> (await window.aDesktop.session()).id);
  await page.getByLabel('事项名称').first().click({button:'right'});
  await page.getByRole('button',{name:'新建事项',exact:true}).click();
  await page.getByLabel('事项名称').last().fill('免登录重启保存验证');
  await page.getByLabel('事项名称').last().press('Tab');
  await expect(page.getByLabel('事项名称').last()).toHaveValue('免登录重启保存验证');
  console.log('PASS: fresh profile entered workspace without email or password; task saved');
}finally{await first.close()}
const second=await launch();
try{
  const page=await second.firstWindow();
  await expect(page.getByLabel('事项名称').last()).toHaveValue('免登录重启保存验证',{timeout:30000});
  const restored=await page.evaluate(async()=> (await window.aDesktop.session()).id);
  if(restored!==userId)throw new Error('Local identity changed after restart');
  console.log('PASS: restart retained local identity and persisted task');
}finally{await second.close()}
