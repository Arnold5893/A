import { test, expect, _electron as electron } from '@playwright/test';
import { openEmailLogin } from './auth';
import { resolve } from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { zipSync, strToU8 } from 'fflate';
import { randomUUID } from 'node:crypto';
test('Electron 本地界面：注册 → 今天 → 日历 → 总记录 → 双账号评论 → 撤销共享',async()=>{
 const nonce=randomUUID();const email=`desktop-${nonce}@example.com`;const friendEmail=`friend-${nonce}@example.com`;const userData=resolve(`.local/e2e-${nonce}`);const friendData=resolve(`.local/e2e-friend-${nonce}`);await mkdir(userData,{recursive:true});await mkdir(friendData,{recursive:true});await Promise.all([userData,friendData].map(dir=>writeFile(resolve(dir,'config.json'),JSON.stringify({serverUrl:'http://localhost:3101'}))));
 const launch=(path:string)=>electron.launch({...(process.env.A_TEST_EXECUTABLE?{executablePath:resolve(process.env.A_TEST_EXECUTABLE),args:[]}:{args:[resolve('apps/desktop')]}),env:{...process.env,A_USER_DATA:path},timeout:30000});
 let ownerClosed=false;const owner=await launch(userData);const page=await owner.firstWindow();const failures:string[]=[];page.on('pageerror',e=>failures.push(e.message));
 const signup=async(p:typeof page,email:string,name:string)=>{await openEmailLogin(p);await p.getByText('创建账号',{exact:true}).click();await p.getByText('服务地址',{exact:true}).click();await p.getByRole('textbox',{name:'服务地址',exact:true}).fill('http://localhost:3101');await p.getByLabel('名字',{exact:true}).fill(name);await p.getByLabel('邮箱',{exact:true}).fill(email);await p.getByLabel('密码',{exact:true}).fill('Desktop-password-123');await p.getByRole('button',{name:'注册',exact:true}).click();await expect(p.getByRole('button',{name:'Today',exact:true})).toBeVisible();};
 try{
  await signup(page,email,'验收用户');await expect(page.getByLabel('文档标题',{exact:true})).toBeVisible();await expect(page.getByLabel('事项名称').first()).toBeVisible();
  await page.getByLabel('事项名称').last().press('Enter');await page.getByLabel('新事项标题').last().fill('完成第一项计划');await page.getByLabel('新事项标题').last().press('Enter');await expect(page.getByLabel('事项名称')).toHaveCount(4);
  await page.getByRole('checkbox',{name:'完成 完成第一项计划',exact:true}).click();await expect(page.getByRole('checkbox',{name:'完成 完成第一项计划',exact:true})).toBeChecked();
  await mkdir('docs/screenshots',{recursive:true});await page.screenshot({path:'docs/screenshots/today.png'});
  await page.locator('.file-tree .tree-label').filter({hasText:'每日计划'}).first().click({button:'right'});const recordToggle=page.locator('.context-card').getByRole('button',{name:'连接总记录',exact:true});if(await recordToggle.getAttribute('aria-pressed')!=='true')await recordToggle.click();await expect(recordToggle).toHaveAttribute('aria-pressed','true');await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'日历',exact:true}).first().click();await page.screenshot({path:'docs/screenshots/calendar.png'});await page.getByRole('button',{name:'日',exact:true}).click();await expect(page.getByText('完成第一项计划',{exact:true}).filter({visible:true}).first()).toBeVisible();
  await page.getByRole('button',{name:'总记录',exact:true}).first().click();await expect(page.getByRole('table')).toBeVisible();await page.screenshot({path:'docs/screenshots/records.png'});
  const friend=await launch(friendData);const fp=await friend.firstWindow();await signup(fp,friendEmail,'验收朋友');
  try{
   await page.getByRole('button',{name:'共享',exact:true}).click();await page.getByLabel('朋友的注册邮箱').fill(friendEmail);await page.getByRole('button',{name:'添加',exact:true}).click();await expect(page.getByText(friendEmail,{exact:true})).toBeVisible();await page.getByRole('dialog').getByLabel('关闭',{exact:true}).click();
   await fp.reload();await fp.getByRole('button',{name:'验收用户 的总记录',exact:true}).click();await expect(fp.getByRole('table')).toBeVisible();await fp.getByRole('button',{name:'打开',exact:true}).first().click({force:true});await fp.getByRole('textbox',{name:'评论内容'}).fill('收到这条记录');await fp.getByRole('button',{name:'发送',exact:true}).click();await expect(fp.getByText('收到这条记录',{exact:true})).toBeVisible();
   await page.getByRole('button',{name:'共享',exact:true}).click();const sharing=page.getByRole('dialog',{name:'共享总记录',exact:true});await expect(sharing).toBeVisible();await sharing.getByRole('button',{name:'撤销',exact:true}).click();await expect(page.getByText(friendEmail,{exact:true})).toHaveCount(0);
  }finally{await friend.close();}
  await page.getByRole('dialog').getByLabel('关闭',{exact:true}).click();
  const fixtureDir=resolve('.local/import-fixtures');await mkdir(fixtureDir,{recursive:true});
  const md=resolve(fixtureDir,'中文笔记.md'),txt=resolve(fixtureDir,'纯文本.txt'),docx=resolve(fixtureDir,'Word示例.docx');
  await writeFile(md,'# 导入的中文标题\n\n- [x] 普通勾选\n\n**粗体内容**');await writeFile(txt,'纯文本内容\n# 不推断标题');
  await writeFile(docx,zipSync({'[Content_Types].xml':strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),'word/document.xml':strToU8('<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Word 中文正文</w:t></w:r></w:p></w:body></w:document>')}));
  await owner.evaluate(({dialog},paths)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:paths});},[md,txt,docx]);
  await page.locator('.file-tree .tree-label').filter({hasText:/^文档$/}).first().click({button:'right'});await page.getByRole('button',{name:'打开文件夹总览',exact:true}).click();
  await page.getByRole('button',{name:'新建',exact:true}).click();await page.getByRole('button',{name:'导入文件',exact:true}).click();await page.getByRole('button',{name:'选择本地文件',exact:true}).click();await page.getByRole('button',{name:'开始导入',exact:true}).click();
  await expect.poll(async()=>page.evaluate(async()=>{const results=await window.aDesktop!.imports.status();return results.filter(r=>r.documentId).length;}),{timeout:20000}).toBe(3);
  await page.screenshot({path:'docs/screenshots/imports.png'});
  await page.getByRole('dialog').getByRole('button',{name:'打开',exact:true}).first().click();await expect(page.getByLabel('文档正文')).toContainText('导入的中文标题');
  const boundaries=await page.evaluate(()=>({node:typeof (window as unknown as {require?:unknown}).require,api:typeof window.aDesktop,token:localStorage.getItem('bearer_token')}));expect(boundaries).toEqual({node:'undefined',api:'object',token:null});
  await page.getByLabel('文档正文').press('End');await page.getByLabel('文档正文').press('Enter');await page.getByLabel('文档正文').pressSequentially('保存后重启验证');
  await expect(page.getByText('已保存',{exact:true})).toBeVisible();
  await owner.close();ownerClosed=true;const restarted=await launch(userData);try{const restored=await restarted.firstWindow();await expect(restored.getByRole('button',{name:'Today',exact:true})).toBeVisible();await restored.keyboard.press('Control+k');await restored.getByRole('button',{name:'中文笔记',exact:true}).click();await expect(restored.getByLabel('文档正文')).toContainText('保存后重启验证');await restored.getByRole('button',{name:'Today',exact:true}).click();await expect(restored.getByLabel('事项名称')).toHaveCount(4);await restored.locator('.task-reference').last().click({button:'right'});await restored.getByRole('button',{name:'事项详情',exact:true}).click();await restored.getByRole('button',{name:'删除事项',exact:true}).click();await expect(restored.getByLabel('事项名称')).toHaveCount(3);}finally{await restarted.close();}
  expect(failures).toEqual([]);
 }finally{if(!ownerClosed)await owner.close();}
});
