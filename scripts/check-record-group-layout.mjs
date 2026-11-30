import { _electron as electron, expect } from '@playwright/test';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
const app=await electron.launch({args:[resolve('apps/desktop')],env:{...process.env,A_USER_DATA:resolve('.local/group-layout-'+randomUUID())}});
try{
 const page=await app.firstWindow();await expect(page.getByLabel('事项名称')).toHaveCount(3,{timeout:30000});
 const request=(operation,input)=>page.evaluate(async({operation,input})=>(await window.aDesktop.request(operation,input)).data,{operation,input});
 const date=await page.locator('.today-date-control .date-trigger').innerText();const id=(await request('resolveToday',{date})).documentId;
 const before=await request('document',{id});
 const group=page.locator('.record-group').first();await group.hover();await group.getByRole('button',{name:'切换为表格',exact:true}).click();await expect(group).toHaveClass(/as-table/);
 await group.hover();const metrics=await group.evaluate(el=>{const button=el.querySelector('.group-controls'),head=el.querySelector('.record-table thead tr'),row=el.querySelector('.record-table tbody tr');return{group:el.getBoundingClientRect().toJSON(),button:button.getBoundingClientRect().toJSON(),head:head.getBoundingClientRect().toJSON(),row:row.getBoundingClientRect().toJSON(),scrollHeight:el.scrollHeight,clientHeight:el.clientHeight,completion:head.firstElementChild.getBoundingClientRect().width};});

 expect(metrics.button.y).toBeGreaterThanOrEqual(metrics.group.y);expect(metrics.completion).toBeGreaterThanOrEqual(44);expect(metrics.scrollHeight).toBeLessThanOrEqual(metrics.clientHeight+1);
 for(const name of ['进度','标签','反思与记录']){await group.getByRole('button',{name:'在右侧新增列',exact:true}).click();await page.locator('.context-card').getByRole('button',{name,exact:true}).click();}
 await expect(group.locator('.record-table th')).toHaveCount(7);
 for(const width of [900,1366,1920]){
  await app.evaluate(({BrowserWindow},width)=>BrowserWindow.getAllWindows()[0].setSize(width,800),width);
  const dimensions=await group.evaluate(el=>{const head=el.querySelector('.record-table thead tr'),row=el.querySelector('.record-table tbody tr'),scroll=el.querySelector('.table-scroll');const positions=items=>items.map((c,i)=>{const r=c.getBoundingClientRect();return r.x;});return{header:positions(Array.from(head.children)),cells:positions(Array.from(row.children).filter(c=>getComputedStyle(c).display!=='none')),group:el.getBoundingClientRect().toJSON(),control:el.querySelector('.group-view-toggle').getBoundingClientRect().toJSON(),scrollHeight:scroll.scrollHeight,clientHeight:scroll.clientHeight};});
  expect(dimensions.header.length).toBe(dimensions.cells.length);dimensions.header.forEach((x,i)=>expect(Math.abs(x-dimensions.cells[i])).toBeLessThan(1));expect(dimensions.scrollHeight).toBeLessThanOrEqual(dimensions.clientHeight+1);expect(dimensions.control.y).toBeGreaterThanOrEqual(dimensions.group.y);await expect(group.getByRole('button',{name:'切换为待办列表',exact:true})).toBeVisible();
 }
 await group.getByRole('button',{name:'切换为待办列表',exact:true}).click();await expect(group).not.toHaveClass(/as-table/);
 await page.keyboard.press('Control+s');await expect(page.getByText('已保存',{exact:true})).toBeVisible();await page.reload();await expect(group).not.toHaveClass(/as-table/);await expect(group.locator('.task-title')).toHaveCount(3);
 const after=await request('document',{id});expect(after.tasks.map(t=>t.id).sort()).toEqual(before.tasks.map(t=>t.id).sort());
 const content={type:'doc',content:[{type:'columns',attrs:{nodeId:randomUUID()},content:[{type:'column',attrs:{nodeId:randomUUID(),width:6},content:[{...after.content.content.find(n=>n.type==='recordGroup'),attrs:{...after.content.content.find(n=>n.type==='recordGroup').attrs,presentation:'table'}}]},{type:'column',attrs:{nodeId:randomUUID(),width:6},content:[{type:'paragraph',content:[{type:'text',text:'另一栏内容'}]}]}]},{type:'paragraph'}]};
 await request('saveDocument',{id,content,schemaVersion:1,expectedVersion:after.version,clientMutationId:randomUUID()});await page.reload();await expect(group).toHaveClass(/as-table/);await expect(group.locator('.record-table th')).toHaveCount(7);
 const scroll=group.locator('.table-scroll');expect(await scroll.evaluate(el=>el.scrollWidth>el.clientWidth)).toBe(true);await scroll.evaluate(el=>{el.scrollLeft=el.scrollWidth;});expect(await scroll.evaluate(el=>el.scrollLeft)).toBeGreaterThan(0);await group.getByRole('button',{name:'切换为待办列表',exact:true}).click();await expect(group).not.toHaveClass(/as-table/);await expect(page.getByText('另一栏内容',{exact:true})).toBeVisible();
 console.log('PASS: table controls remain reachable, completion header fits, no inner vertical clip, round trip preserves task IDs');
}finally{await app.close();}
