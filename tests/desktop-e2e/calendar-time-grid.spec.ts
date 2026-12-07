import {test,expect,_electron as electron} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {openEmailLogin} from './auth';

test('分钟标记、标签避让、并行分栏、局部聚合与分钟拖动',async()=>{
  const email=`timegrid-${randomUUID()}@example.com`,password='Calendar-password-123';
  const signup=await fetch('http://localhost:3101/api/auth/sign-up/email',{method:'POST',headers:{'Content-Type':'application/json',Origin:'http://localhost:3101'},body:JSON.stringify({email,password,name:'时间布局验收',timezone:'Asia/Shanghai'})});expect(signup.ok).toBe(true);
  const dir=resolve(`.local/timegrid-${randomUUID()}`);await mkdir(dir,{recursive:true});await writeFile(resolve(dir,'config.json'),JSON.stringify({serverUrl:'http://localhost:3101'}));
  const app=await electron.launch({args:[resolve('apps/desktop')],env:{...process.env,A_USER_DATA:dir}});
  try{
    const page=await app.firstWindow();await openEmailLogin(page);await page.getByLabel('邮箱',{exact:true}).fill(email);await page.getByLabel('密码',{exact:true}).fill(password);await page.getByRole('button',{name:'登录',exact:true}).click();await expect(page.getByLabel('文档标题')).toBeVisible();
    await page.clock.setFixedTime(new Date('2026-12-04T04:00:00Z'));await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1500,950));
    const ids=await page.evaluate(async()=>{
      type Task=import('../../packages/contracts/index.js').TaskDTO;const api=async<T,>(op:import('../../packages/contracts/index.js').Operation,input:Record<string,unknown>)=>(await window.aDesktop!.request<{data:T}>(op,input)).data;
      const create=async(title:string,start:string,end:string)=>{const task=await api<Task>('createTask',{title,recordDate:'2026-12-04',directCalendar:true,directRecords:true});await api('updateTask',{id:task.id,expectedVersion:task.version,scheduledStart:new Date(`2026-12-04T${start}:00+08:00`).toISOString(),scheduledEnd:new Date(`2026-12-04T${end}:00+08:00`).toISOString()});return task.id;};
      const shortA=await create('了解 Alembic','20:06','20:07'),shortB=await create('第二条三分钟事项','20:09','20:12');
      const parallelA=await create('并行甲','19:00','19:30'),parallelB=await create('并行乙','19:10','19:40');
      const dense=[];for(let i=0;i<12;i++)dense.push(await create(`密集事项 ${i}`,`20:${25+i}`,`20:${26+i}`));
      return {shortA,shortB,parallelA,parallelB,dense};
    });
    await page.getByRole('button',{name:'日历',exact:true}).first().click();await page.getByRole('button',{name:'周',exact:true}).click();
    const column=page.locator('.calendar-time-day-lane[data-calendar-date="2026-12-04"]');
    await page.locator('.time-grid-scroll').evaluate(el=>{el.scrollTop=18*108;});
    const markerA=column.locator(`.time-real-marker[data-task-id="${ids.shortA}"]`),markerB=column.locator(`.time-real-marker[data-task-id="${ids.shortB}"]`);
    expect((await markerA.boundingBox())!.height).toBeCloseTo(1.8,1);expect((await markerB.boundingBox())!.y-(await markerA.boundingBox())!.y).toBeCloseTo(5.4,1);
    const a=column.locator(`.time-label[data-task-id="${ids.shortA}"]`),b=column.locator(`.time-label[data-task-id="${ids.shortB}"]`);
    await expect(a).toHaveCount(1);await expect(b).toHaveCount(1);const ra=(await a.boundingBox())!,rb=(await b.boundingBox())!;expect(rb.y>=ra.y+ra.height||rb.x>=ra.x+ra.width).toBe(true);
    const parallelA=column.locator(`.time-label[data-task-id="${ids.parallelA}"]`),parallelB=column.locator(`.time-label[data-task-id="${ids.parallelB}"]`);
    const pa=(await parallelA.boundingBox())!,pb=(await parallelB.boundingBox())!;expect(pa.x+pa.width).toBeLessThanOrEqual(pb.x);expect(pa.height).toBeCloseTo(54,0);
    const group=column.locator('.time-label.is-group').first();await expect(group).toBeVisible();await group.hover();const preview=page.getByRole('dialog',{name:'局部事项组'});await expect(preview).toBeVisible();await preview.hover();await expect(preview.getByText('密集事项 0',{exact:true})).toBeVisible();await expect(preview.getByText('了解 Alembic',{exact:true})).toHaveCount(0);
    await preview.getByLabel('保持展开').click();await page.getByRole('button',{name:'回到今天'}).hover();await expect(preview).toBeVisible();await preview.getByLabel('关闭浮层').click();
    await b.hover();const one=page.getByRole('dialog',{name:'事项预览'});await expect(one).toBeVisible();await one.getByRole('checkbox',{name:'完成 第二条三分钟事项'}).click();await expect(one.getByRole('checkbox')).toBeChecked();await one.getByLabel('关闭浮层').click();
    // The label has moved down to avoid a collision. Drag delta must use the true start.
    const before=(await b.boundingBox())!;await page.mouse.move(before.x+before.width/2,before.y+before.height/2);await page.mouse.down();await page.mouse.move(before.x+before.width/2,before.y+before.height/2+9,{steps:5});await page.mouse.up();
    await expect.poll(async()=>page.evaluate(async id=>(await window.aDesktop!.request<{data:{scheduledStart:string}}>('task',{id})).data.scheduledStart,ids.shortB)).toBe('2026-12-04T12:14:00.000Z');
    const saved=await page.evaluate(async id=>(await window.aDesktop!.request<{data:import('../../packages/contracts/index.js').TaskDTO}>('task',{id})).data,ids.shortB);expect(Date.parse(saved.scheduledEnd!)-Date.parse(saved.scheduledStart!)).toBe(3*60000);
    await page.getByRole('button',{name:'日',exact:true}).click();await expect(page.locator('.time-grid.day-mode')).toBeVisible();await page.locator('.time-grid-scroll').evaluate(el=>{el.scrollTop=18*108;});
    await expect(page.locator('.time-grid-legend')).toContainText('准确时间');await page.getByLabel('放大时间轴',{exact:true}).click();await expect(page.locator('.time-grid')).toHaveCSS('--time-hour','180px');
    await page.screenshot({path:'test-results/time-grid-day.png'});
    await page.getByRole('button',{name:'周',exact:true}).click();await expect(page.locator('.calendar-time-day-lane')).toHaveCount(7);await expect(page.locator('.time-grid')).toHaveCSS('--time-hour','180px');
    await page.locator('.time-grid-scroll').evaluate(el=>{el.scrollTop=18*180;});await page.screenshot({path:'test-results/time-grid-week.png'});
    const resizeHandle=column.locator(`.time-label[data-task-id="${ids.parallelA}"] .time-duration-handle`),handle=(await resizeHandle.boundingBox())!;
    await page.mouse.move(handle.x+handle.width/2,handle.y+handle.height/2);await page.mouse.down();await page.mouse.move(handle.x+handle.width/2,handle.y+handle.height/2+6,{steps:3});await page.mouse.up();
    await expect.poll(async()=>page.evaluate(async id=>(await window.aDesktop!.request<{data:{scheduledEnd:string}}>('task',{id})).data.scheduledEnd,ids.parallelA)).toBe('2026-12-04T11:32:00.000Z');
    // The gesture intentionally suppresses clicks for 100ms to avoid opening after a resize.
    await page.waitForTimeout(120);await column.locator(`.time-label[data-task-id="${ids.shortA}"]`).click();await expect(page.getByRole('dialog',{name:'事项详情'})).toBeVisible();
    await expect(page.getByLabel('开始时间',{exact:true})).toHaveValue('20:06');await expect(page.getByLabel('结束时间',{exact:true})).toHaveAttribute('step','60');await page.getByLabel('结束时间',{exact:true}).fill('20:08');await page.getByLabel('事项标题',{exact:true}).click();
    await expect.poll(async()=>page.evaluate(async id=>(await window.aDesktop!.request<{data:{scheduledEnd:string}}>('task',{id})).data.scheduledEnd,ids.shortA)).toBe('2026-12-04T12:08:00.000Z');await page.getByLabel('关闭事项详情',{exact:true}).click();
    const box=(await column.boundingBox())!;await page.mouse.dblclick(box.x+box.width-9,box.y+1190*3);
    const create=page.getByRole('dialog',{name:'新建事项'});await expect(create).toBeVisible();await expect(page.getByLabel('新事项开始时间',{exact:true})).toHaveValue('19:50');await page.getByLabel('新事项名称').fill('分钟级新增');await page.getByLabel('新事项结束时间',{exact:true}).fill('19:51');await create.getByRole('button',{name:'创建',exact:true}).click();await expect(create).toHaveCount(0);
    await expect(column.locator('.time-real-marker[data-start-minute="1190"][data-end-minute="1191"]')).toHaveCount(1);
    await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1050,800));
    await expect.poll(async()=>page.locator('.time-grid-columns').evaluate(el=>el.getBoundingClientRect().width)).toBeLessThan(800);
    const overflow=await column.locator('.time-label').evaluateAll(elements=>elements.some(el=>{const r=el.getBoundingClientRect(),parent=el.closest('.calendar-time-day-lane')!.getBoundingClientRect();return r.left<parent.left-1||r.right>parent.right+1;}));expect(overflow).toBe(false);
    await page.screenshot({path:'test-results/time-grid-narrow.png'});
  }finally{await app.close();}
});
