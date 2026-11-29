import { _electron as electron, expect } from '@playwright/test';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
const app=await electron.launch({args:[resolve('apps/desktop')],env:{...process.env,A_USER_DATA:resolve('.local/tree-trash-'+randomUUID())},timeout:30000});
try{
 const page=await app.firstWindow();
 await expect(page.getByRole('button',{name:'Today',exact:true})).toBeVisible({timeout:30000});
 const ids=await page.evaluate(async()=>{
  const request=async(operation,input)=>(await window.aDesktop.request(operation,input)).data;
  const a=await request('createNode',{kind:'folder',title:'测试源文件夹'});
  const b=await request('createNode',{kind:'folder',title:'测试目标文件夹'});
  const file=await request('createNode',{kind:'document',parentId:a.id,title:'待移动文档',useFolderTemplate:false});
  return {a:a.id,b:b.id,file:file.id};
 });
 await page.reload();
 await page.getByRole('button',{name:'展开 测试源文件夹',exact:true}).click();
 const row=id=>page.locator('[data-node-id="'+id+'"]');
 await row(ids.file).dragTo(row(ids.b));
 await expect.poll(async()=>page.evaluate(async id=>(await window.aDesktop.request('bootstrap')).data.nodes.find(n=>n.id===id).parentId,ids.file)).toBe(ids.b);
 await row(ids.file).click({button:'right'});
 await page.getByRole('button',{name:'重命名',exact:true}).click();
 await page.getByLabel('重命名',{exact:true}).fill('移动并改名');
 await page.getByLabel('重命名',{exact:true}).press('Enter');
 await expect(page.getByLabel('重命名',{exact:true})).toHaveCount(0);
 await row(ids.file).getByRole('button').click();
 await expect(page.getByLabel('文档标题',{exact:true})).toHaveValue('移动并改名');
 await page.locator('.breadcrumbs').getByRole('button',{name:'测试目标文件夹',exact:true}).click();
 await expect(page.locator('.folder-page h1')).toHaveText('测试目标文件夹');
 await row(ids.b).click({button:'right'});
 await page.getByRole('menu').getByRole('button',{name:'删除',exact:true}).click();
 await expect(row(ids.b)).toHaveCount(0);
 await page.getByRole('button',{name:'回收站',exact:true}).click();
 await page.getByRole('button',{name:'恢复 测试目标文件夹',exact:true}).click();
 await expect(row(ids.b)).toHaveCount(1);
 await expect(page.getByRole('dialog',{name:'回收站',exact:true})).toBeVisible();
 await page.screenshot({path:'docs/screenshots/v2-trash.png'});
 console.log('PASS: real cross-folder drag with correct node parent, right-click rename, clickable folder breadcrumb, soft delete/restore in overlay');
}finally{await app.close()}
