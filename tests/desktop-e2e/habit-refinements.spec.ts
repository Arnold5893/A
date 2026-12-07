import {test,expect,_electron as electron} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {openEmailLogin} from './auth';

test('移除重复标题提示，删除习惯保留历史，截断标题仍可查看全文',async()=>{
  const email=`habit-ui-${randomUUID()}@example.com`,password='Habit-password-123';
  const signup=await fetch('http://localhost:3101/api/auth/sign-up/email',{method:'POST',headers:{'Content-Type':'application/json',Origin:'http://localhost:3101'},body:JSON.stringify({email,password,name:'习惯界面验收',timezone:'Asia/Shanghai'})});expect(signup.ok).toBe(true);
  const dir=resolve(`.local/habit-ui-${randomUUID()}`);await mkdir(dir,{recursive:true});await writeFile(resolve(dir,'config.json'),JSON.stringify({serverUrl:'http://localhost:3101'}));
  const app=await electron.launch({args:[resolve('apps/desktop')],env:{...process.env,A_USER_DATA:dir}});
  try{
    const page=await app.firstWindow();await openEmailLogin(page);await page.getByLabel('邮箱',{exact:true}).fill(email);await page.getByLabel('密码',{exact:true}).fill(password);await page.getByRole('button',{name:'登录',exact:true}).click();await expect(page.getByLabel('文档标题')).toBeVisible();
    const data=await page.evaluate(async()=>{
      type Task=import('../../packages/contracts/index.js').TaskDTO;type Boot=import('../../packages/contracts/index.js').BootstrapDTO;
      const api=async<T,>(op:import('../../packages/contracts/index.js').Operation,input:Record<string,unknown>={})=>(await window.aDesktop!.request<{data:T}>(op,input)).data;
      const boot=await api<Boot>('bootstrap'),habit=boot.habits.find(h=>h.title==='健身')!;
      const current=(await api<Task[]>('calendar',{limit:200})).find(task=>task.habitId===habit.id)!;
      await api('updateTask',{id:current.id,expectedVersion:current.version,completed:true});await api('addTime',{id:current.id,durationSeconds:600,note:'保留历史用时'});
      const folder=boot.nodes.find(node=>node.kind==='folder'&&node.title==='文档')!;
      const longTitle='用于验证被截断后仍然可以查看完整标题的文档'.repeat(6);
      await api('createNode',{kind:'document',parentId:folder.id,title:'短标题'});await api('createNode',{kind:'document',parentId:folder.id,title:longTitle});
      return {habitId:habit.id,taskId:current.id,folderId:folder.id,longTitle};
    });
    await page.getByRole('button',{name:'习惯',exact:true}).click();const row=page.locator(`[data-habit-id="${data.habitId}"]`);
    await row.locator('.hcm-name').hover();await page.waitForTimeout(450);await expect(page.getByRole('tooltip')).toHaveCount(0);await expect(row.locator('.hcm-name')).not.toHaveAttribute('title');
    await row.locator('.hcm-meta').hover();await page.waitForTimeout(450);await expect(page.getByRole('tooltip')).toHaveCount(0);
    const more=row.getByRole('button',{name:'更多操作 健身',exact:true});await more.hover();await expect(page.getByRole('tooltip')).toHaveText('更多操作 健身');await more.click();await page.getByRole('button',{name:'删除习惯',exact:true}).click();
    const confirm=page.getByRole('dialog',{name:'删除「健身」？',exact:true});await expect(confirm).toBeVisible();await expect(confirm.getByText('停止之后的重复安排。已有打卡和用时记录会保留。',{exact:true})).toBeVisible();await expect(confirm.getByRole('checkbox')).toHaveCount(0);await expect(confirm.getByRole('button')).toHaveCount(2);await expect(confirm.getByRole('button',{name:'删除',exact:true})).toHaveCSS('color','rgb(255, 255, 255)');
    await page.screenshot({path:resolve('.local/habit-delete-preview.png')});await confirm.getByRole('button',{name:'取消',exact:true}).click();await expect(confirm).toHaveCount(0);await expect(row).toBeVisible();
    await more.click();await page.getByRole('button',{name:'删除习惯',exact:true}).click();await confirm.getByRole('button',{name:'删除',exact:true}).click();await expect(confirm).toHaveCount(0);await expect(row).toHaveCount(0);
    const kept=await page.evaluate(async id=>(await window.aDesktop!.request<{data:import('../../packages/contracts/index.js').TaskDTO}>('task',{id})).data,data.taskId);expect(kept.completed).toBe(true);expect(kept.actualSeconds).toBe(600);expect(kept.entries?.[0].note).toBe('保留历史用时');
    await page.getByRole('dialog',{name:'习惯',exact:true}).getByRole('button',{name:'关闭',exact:true}).click();await page.reload();await expect(page.getByLabel('文档标题')).toBeVisible();await page.locator(`[data-node-id="${data.folderId}"] .tree-label`).click({button:'right'});await page.getByRole('button',{name:'打开文件夹总览',exact:true}).click();
    const short=page.locator('.gallery-info strong').filter({hasText:'短标题'});await short.hover();await page.waitForTimeout(450);await expect(page.getByRole('tooltip')).toHaveCount(0);
    const long=page.locator('.gallery-info strong').filter({hasText:data.longTitle});await long.hover();await expect(page.getByRole('tooltip')).toHaveText(data.longTitle);
  }finally{await app.close();}
});
