import {test,expect,_electron as electron} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {today} from '../../packages/date/index.js';
import {openEmailLogin} from './auth';
test('新建事项布局、日期卡片及输入状态保持一致且稳定',async()=>{
 const email=`surface-${randomUUID()}@example.com`,password='Surface-password-123';
 expect((await fetch('http://localhost:3101/api/auth/sign-up/email',{method:'POST',headers:{'Content-Type':'application/json',Origin:'http://localhost:3101'},body:JSON.stringify({email,password,name:'界面一致性验收',timezone:'Asia/Shanghai'})})).ok).toBe(true);
 const dir=resolve(`.local/surface-${randomUUID()}`);await mkdir(dir,{recursive:true});await writeFile(resolve(dir,'config.json'),JSON.stringify({serverUrl:'http://localhost:3101'}));
 const app=await electron.launch({args:[resolve('apps/desktop')],env:{...process.env,A_USER_DATA:dir}});
 try{
  const page=await app.firstWindow();await openEmailLogin(page);await page.getByLabel('邮箱',{exact:true}).fill(email);await page.getByLabel('密码',{exact:true}).fill(password);await page.getByRole('button',{name:'登录',exact:true}).click();await expect(page.getByLabel('文档标题')).toBeVisible();
  const status=page.locator('.save-state');await expect(status).toHaveText('已保存');
  await status.evaluate(element=>{const sizes=[element.getBoundingClientRect().width];new MutationObserver(()=>{sizes.push(element.getBoundingClientRect().width);(element as HTMLElement).dataset.sizes=JSON.stringify(sizes);}).observe(element,{subtree:true,childList:true,characterData:true});});
  await page.locator('.prose-editor').click();await page.keyboard.press('Control+End');await page.keyboard.press('Enter');await page.keyboard.insertText('检查保存反馈布局');await expect(status).toHaveText('已保存');await expect.poll(()=>status.getAttribute('data-sizes')).not.toBeNull();
  const sizes=await status.evaluate(element=>JSON.parse((element as HTMLElement).dataset.sizes!) as number[]);expect.soft(Math.max(...sizes)-Math.min(...sizes),'文档保存反馈不挤动工具栏').toBeLessThanOrEqual(1);
  await page.getByRole('button',{name:'搜索',exact:true}).click();const searchDialog=page.getByRole('dialog',{name:'搜索',exact:true}),search=searchDialog.getByRole('textbox',{name:'搜索私人空间',exact:true});const searchY=(await search.boundingBox())!.y;await search.fill('没有匹配文档-'+Date.now());expect.soft((await search.boundingBox())!.y,'搜索结果变化时输入框位置保持稳定').toBeCloseTo(searchY,0);await searchDialog.getByRole('button',{name:'关闭',exact:true}).click();
  const day=today('Asia/Shanghai');await page.getByRole('button',{name:'日历',exact:true}).first().click();await page.getByRole('button',{name:'查看 '+day,exact:true}).click();await page.getByRole('button',{name:'新增事项',exact:true}).click();
  const create=page.getByRole('dialog',{name:'新建事项',exact:true});await expect(create).toBeVisible();const name=create.getByLabel('新事项名称',{exact:true});
  const inputBox=(await name.boundingBox())!,dialog=(await create.boundingBox())!;expect.soft(dialog.width,'短表单使用紧凑弹窗').toBeLessThanOrEqual(420);expect.soft(inputBox.width/dialog.width,'名称输入占据表单可用宽度').toBeGreaterThan(.8);
  await create.screenshot({path:'test-results/new-task-dialog.png'});
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1050,800));const narrow=(await create.boundingBox())!;expect(narrow.x).toBeGreaterThanOrEqual(8);expect(narrow.y).toBeGreaterThanOrEqual(8);expect(await create.evaluate(element=>element.scrollWidth<=element.clientWidth)).toBe(true);
  await name.fill('界面验收新事项');const start=create.getByLabel('新事项开始时间',{exact:true}),startBox=start.locator('xpath=../..');const controlHeight=(await startBox.boundingBox())!.height;await start.fill('bad');await start.press('Enter');await expect(start).toHaveAttribute('aria-invalid','true');expect((await startBox.boundingBox())!.height).toBeCloseTo(controlHeight,0);
  await start.fill('09:00');await name.click();const formHeight=(await create.boundingBox())!.height;await create.getByRole('button',{name:'创建',exact:true}).click();await expect(create.getByText('请同时填写开始和结束时间',{exact:true})).toBeVisible();expect((await create.boundingBox())!.height).toBeCloseTo(formHeight,0);
  await create.getByLabel('新事项结束时间',{exact:true}).fill('09:01');await name.click();await create.getByRole('button',{name:'创建',exact:true}).click();await expect(create).toHaveCount(0);
  await page.getByRole('button',{name:'Today',exact:true}).click();const task=page.locator('[data-task-id]').first();await task.locator('textarea').click({button:'right'});await page.getByRole('button',{name:'事项详情',exact:true}).click();
  const detail=page.getByRole('dialog',{name:'事项详情',exact:true});await detail.locator('.detail-properties .date-trigger').first().click();const picker=page.locator('.date-picker');await expect(picker).toBeVisible();await picker.evaluate(element=>Promise.all(element.getAnimations().map(animation=>animation.finished)));expect.soft((await picker.boundingBox())!.width,'日期卡片与范围筛选宽度统一').toBe(252);
  const calendar=picker.locator('.date-grid'),before=(await calendar.boundingBox())!;await picker.getByLabel('输入日期',{exact:true}).fill('2026-99-99');await picker.getByLabel('输入日期',{exact:true}).press('Enter');await expect(picker.getByText('请输入有效日期',{exact:true})).toBeVisible();expect.soft((await calendar.boundingBox())!.y,'日期校验提示不推移日历').toBeCloseTo(before.y,0);await picker.screenshot({path:'test-results/date-picker-validation.png'});
 }finally{await app.close();}
});
