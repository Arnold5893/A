import {test,expect,_electron as electron} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {openEmailLogin} from './auth';

test('文件夹整行切换展开，右键打开总览，文档保持直接打开',async()=>{
 const email=`sidebar-${randomUUID()}@example.com`,password='Sidebar-password-123';
 const signup=await fetch('http://localhost:3101/api/auth/sign-up/email',{method:'POST',headers:{'Content-Type':'application/json',Origin:'http://localhost:3101'},body:JSON.stringify({email,password,name:'侧栏验收',timezone:'Asia/Shanghai'})});expect(signup.ok).toBe(true);
 const dir=resolve(`.local/sidebar-folders-${randomUUID()}`);await mkdir(dir,{recursive:true});await writeFile(resolve(dir,'config.json'),JSON.stringify({serverUrl:'http://localhost:3101'}));
 const app=await electron.launch({args:[resolve('apps/desktop')],env:{...process.env,A_USER_DATA:dir}});
 try{
  const page=await app.firstWindow();await openEmailLogin(page);await page.getByLabel('邮箱',{exact:true}).fill(email);await page.getByLabel('密码',{exact:true}).fill(password);await page.getByRole('button',{name:'登录',exact:true}).click();await expect(page.getByLabel('文档标题')).toBeVisible();
  const ids=await page.evaluate(async()=>{const request=async(input:Record<string,unknown>)=>(await window.aDesktop!.request<{data:{id:string}}>('createNode',input)).data.id;const folder=await request({kind:'folder',title:'展开测试'});const nested=await request({kind:'folder',parentId:folder,title:'内层文件夹'});const doc=await request({kind:'document',parentId:folder,title:'子文档'});const deep=await request({kind:'document',parentId:nested,title:'内层文档'});return{folder,nested,doc,deep};});
  await page.reload();const title=page.getByLabel('文档标题'),original=await title.inputValue();
  const row=(id:string)=>page.locator(`.file-tree [data-node-id="${id}"]`);const folder=row(ids.folder);const child=row(ids.doc);
  await expect(child).toHaveCount(0);
  await folder.click({position:{x:3,y:12}});await expect(child).toBeVisible();await expect(title).toHaveValue(original);
  await folder.locator('.tree-label').click();await expect(child).toHaveCount(0);await expect(title).toHaveValue(original);
  await folder.getByRole('button',{name:'展开 展开测试',exact:true}).click();await expect(child).toBeVisible();
  await row(ids.nested).locator('.tree-label').click();await expect(row(ids.deep)).toBeVisible();
  await folder.locator('.tree-label').press('Enter');await expect(child).toHaveCount(0);
  await folder.locator('.tree-label').press('Space');await expect(child).toBeVisible();await expect(row(ids.deep)).toBeVisible();
  await folder.click({button:'right'});await expect(child).toBeVisible();await expect(title).toHaveValue(original);await page.getByRole('button',{name:'打开文件夹总览',exact:true}).click();
  await expect(page.getByRole('heading',{name:'展开测试',exact:true})).toBeVisible();await expect(page.locator('.gallery-card')).toHaveCount(2);
  await page.getByRole('button',{name:'列表',exact:true}).click();await expect(page.locator('.folder-list-item:not(.new)')).toHaveCount(2);
  await child.locator('.tree-label').click();await expect(title).toHaveValue('子文档');
  await child.click({button:'right'});await expect(page.getByRole('button',{name:'打开文件夹总览',exact:true})).toHaveCount(0);await page.keyboard.press('Escape');
  await folder.getByRole('button',{name:'收起 展开测试',exact:true}).click();await expect(child).toHaveCount(0);await expect(title).toHaveValue('子文档');
  await folder.click({button:'right'});await page.getByRole('button',{name:'打开文件夹总览',exact:true}).click();await expect(page.locator('.folder-list-item:not(.new)')).toHaveCount(2);await expect(child).toHaveCount(0);
  await page.screenshot({path:resolve('.local/sidebar-folder-overview.png')});
 }finally{await app.close();}
});
