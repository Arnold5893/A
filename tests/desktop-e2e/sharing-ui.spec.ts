import {test,expect} from '@playwright/test';
import {launchApp} from './launch';
import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {openLocalWorkspace} from './auth';

test('共享操作分区、确认弹窗、默认排序及简洁错误提示',async()=>{
 const user={id:randomUUID(),name:'测试账号',email:'owner@example.com',timezone:'Asia/Shanghai'};
 let members:{id:string;user:{name:string;email:string}}[]=[];
 type Published={workspaceId:string;deviceId:string;generation:string;revision:number;active:boolean;updatedAt:string};
 const spaces:Published[]=[];
 const server=createServer((req,res)=>{void(async()=>{
  let raw='';for await(const chunk of req)raw+=chunk;const body=raw?JSON.parse(raw):{};const path=req.url;
  let payload:unknown={data:{}};
  if(path==='/api/auth/sign-in/email-otp')payload={token:'test-token',user};
  else if(path==='/api/v1/cloud/bootstrap')payload={data:{user,sharedWithMe:[]}};
  else if(path==='/api/v1/publisher'&&req.method==='GET'){const active=spaces.find(space=>space.active)??null;payload={data:{instance:'ui-test',publisher:active,spaces,activeWorkspaceId:active?.workspaceId??null}};}
  else if(path==='/api/v1/publisher/bind'){let own=spaces.find(space=>space.workspaceId===body.workspaceId);if(!own){own={workspaceId:body.workspaceId,deviceId:body.deviceId,generation:'test-generation',revision:-1,active:false,updatedAt:new Date().toISOString()};spaces.push(own);}own.deviceId=body.deviceId;own.generation='test-generation';own.revision=-1;own.updatedAt=new Date().toISOString();for(const space of spaces)space.active=space.workspaceId===body.workspaceId;payload={data:{instance:'ui-test',generation:'test-generation'}};}
  else if(path==='/api/v1/publisher/snapshot'){const own=spaces.find(space=>space.workspaceId===body.snapshot.workspaceId);if(own){own.revision=body.snapshot.revision;own.updatedAt=new Date().toISOString();}payload={data:{revision:own?.revision??-1}};}
  else if(/^\/api\/v1\/publisher\/spaces\/[^/]+\/activate$/.test(path??'')){const id=path!.split('/')[5];for(const space of spaces)space.active=space.workspaceId===id;payload={data:{instance:'ui-test'}};}
  else if(/^\/api\/v1\/publisher\/spaces\/[^/]+$/.test(path??'')&&req.method==='DELETE'){const id=path!.split('/').pop();const index=spaces.findIndex(space=>space.workspaceId===id);if(index>=0)spaces.splice(index,1);payload={data:{removed:true}};}
  else if(path==='/api/v1/shares'&&req.method==='GET')payload={data:members};
  else if(path==='/api/v1/shares'&&req.method==='POST'){const member={id:randomUUID(),user:{name:'朋友',email:body.email}};members.push(member);payload={data:member};}
  else if(path?.startsWith('/api/v1/shares/')&&req.method==='DELETE')members=[];
  res.setHeader('Content-Type','application/json');res.end(JSON.stringify(payload));
 })().catch(()=>{res.statusCode=500;res.end('{}');});});
 await new Promise<void>(done=>server.listen(0,'127.0.0.1',done));const address=server.address();if(!address||typeof address==='string')throw new Error('server address');
 const dir=resolve(`.local/sharing-ui-${randomUUID()}`);await mkdir(dir,{recursive:true});await writeFile(resolve(dir,'config.json'),JSON.stringify({serverUrl:`http://127.0.0.1:${address.port}`}));
 const app=await launchApp({userData:dir});
 try{
  const page=await app.firstWindow();await openLocalWorkspace(page);await expect(page.getByLabel('文档标题')).toBeVisible();
  await page.evaluate(async()=>{await window.aDesktop!.request('createTask',{title:'界面验收记录',directRecords:true});await window.aDesktop!.request('savePreference',{contextKey:'records',dateFilter:{mode:'all',unit:'week',count:1}});});
  await page.getByRole('button',{name:'总记录',exact:true}).first().click();
  const sort=page.getByRole('button',{name:'排序',exact:true});await expect(sort).not.toHaveClass(/active/);await expect(page.locator('.records-toolbar .table-icon')).toHaveCount(0);
  await sort.click();await expect(page.getByRole('button',{name:'恢复时间顺序',exact:true})).toHaveCount(0);await page.getByRole('button',{name:'从新到旧',exact:true}).click();await expect(sort).toHaveClass(/active/);await page.getByRole('button',{name:'从旧到新',exact:true}).click();await expect(sort).not.toHaveClass(/active/);await page.keyboard.press('Escape');
  const relation=page.getByLabel('关联资料',{exact:true}).first();await expect(relation.locator('option').first()).toHaveText('无');await expect(relation.locator('option:checked')).toHaveCSS('background-color','rgb(241, 241, 241)');
  const error=await page.evaluate(async()=>{try{await window.aDesktop!.request('task',{id:'00000000-0000-4000-8000-000000000001'});return '';}catch(e){return (e as Error).message;}});expect(error).not.toMatch(/Error invoking|a-desktop|NOT_FOUND/);expect(error).toMatch(/[\u3400-\u9fff]/);
  await page.getByRole('button',{name:'共享',exact:true}).click();const share=page.locator('.sharing-dialog');await expect(share.getByLabel('共享服务地址')).toBeVisible();await share.getByLabel('共享登录邮箱').fill(user.email);await share.getByRole('button',{name:'发送验证码',exact:true}).click();await share.getByLabel('邮箱验证码').fill('123456');await share.getByRole('button',{name:'验证并登录',exact:true}).click();
  await expect(share.locator('.cloud-account')).toContainText(user.email);await share.getByRole('button',{name:'开启 / 恢复共享发布',exact:true}).click();await expect(share.getByRole('button',{name:'更新共享',exact:true})).toBeVisible();
  await share.getByRole('button',{name:'关闭',exact:true}).click();await expect(share).toHaveCount(0);
  await page.locator('.sidebar-bottom button').filter({hasText:'设置'}).click();const settings=page.getByRole('dialog',{name:'设置',exact:true});await settings.getByRole('button',{name:'账户',exact:true}).click();
  await expect(settings.getByRole('button',{name:'更新共享',exact:true})).toBeVisible();await expect(settings.getByText('本机空间',{exact:true})).toBeVisible();await expect(settings.getByRole('button',{name:'解除绑定',exact:true})).toBeVisible();
  await settings.getByRole('button',{name:'关闭',exact:true}).click();await expect(settings).toHaveCount(0);
  await page.getByRole('button',{name:'共享',exact:true}).click();
  await share.getByRole('button',{name:'添加成员',exact:true}).click();const add=page.getByRole('dialog',{name:'添加共享成员',exact:true});await add.getByLabel('朋友的注册邮箱').fill('friend@example.com');await add.getByRole('button',{name:'添加成员',exact:true}).click();await expect(add).toHaveCount(0);await expect(share.locator('.sharing-members .share-person')).toContainText('friend@example.com');
  await page.screenshot({path:'.local/notes/screenshots/sharing-dialog-refined.png'});
  await share.getByRole('button',{name:'撤销访问',exact:true}).click();const revoke=page.getByRole('dialog',{name:'撤销访问？',exact:true});await revoke.getByRole('button',{name:'取消',exact:true}).click();await expect(share.locator('.sharing-members .share-person')).toHaveCount(1);
  await share.getByRole('button',{name:'撤销访问',exact:true}).click();await page.getByRole('dialog',{name:'撤销访问？',exact:true}).getByRole('button',{name:'撤销访问',exact:true}).click();await expect(share.locator('.sharing-members .share-person')).toHaveCount(0);
  await share.getByRole('button',{name:'添加成员',exact:true}).click();const retained=page.getByRole('dialog',{name:'添加共享成员',exact:true});await retained.getByLabel('朋友的注册邮箱').fill('retained@example.com');await retained.getByRole('button',{name:'添加成员',exact:true}).click();await expect(share.locator('.sharing-members .share-person')).toHaveCount(1);
  await share.getByRole('button',{name:'退出共享账号',exact:true}).click();const exit=page.getByRole('dialog',{name:'退出共享账号？',exact:true});await expect(exit).toContainText('已有成员仍可访问');await exit.getByRole('button',{name:'退出账号',exact:true}).click();await expect(share.getByLabel('共享登录邮箱')).toBeVisible();expect(members.map(member=>member.user.email)).toContain('retained@example.com');
 }finally{await app.close();await new Promise<void>((done,reject)=>server.close(err=>err?reject(err):done()));}
});
