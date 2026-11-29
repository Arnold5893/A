import { _electron as electron, expect } from '@playwright/test';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
const app=await electron.launch({args:[resolve('apps/desktop')],env:{...process.env,A_USER_DATA:resolve('.local/calendar-scroll-'+randomUUID())}});
try{
 const page=await app.firstWindow();
 await expect(page.getByRole('button',{name:'Today',exact:true})).toBeVisible({timeout:30000});
 await page.evaluate(async()=>{
  const date=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(new Date());
  await window.aDesktop.request('createTask',{title:'拖拽自动滚动验收',recordDate:date,directCalendar:true,scheduledStart:undefined});
 });
 // Give this real calendar task an explicit schedule using the normal versioned API.
 await page.evaluate(async()=>{
  const result=await window.aDesktop.request('calendar',{limit:200});
  const task=result.data.find(t=>t.title==='拖拽自动滚动验收');
  await window.aDesktop.request('updateTask',{id:task.id,expectedVersion:task.version,scheduledStart:new Date(task.recordDate+'T09:00:00+08:00').toISOString(),scheduledEnd:new Date(task.recordDate+'T10:30:00+08:00').toISOString()});
 });
 await page.getByRole('button',{name:'日历',exact:true}).first().click();
 await page.getByRole('button',{name:'日',exact:true}).click();
 const scroller=page.locator('.calendar-grid').locator('*').filter({visible:true});
 const info=await scroller.evaluateAll(elements=>elements.filter(e=>e.scrollHeight>e.clientHeight+100&&e.clientHeight>100&&['auto','scroll'].includes(getComputedStyle(e).overflowY)).map((e,i)=>{e.setAttribute('data-calendar-scroll-test',String(i));return {i,top:e.scrollTop,height:e.clientHeight,scrollHeight:e.scrollHeight}}));
 if(!info.length)throw new Error('No time-axis scroll container');
 const target=page.locator('[data-calendar-scroll-test="0"]');
 await target.evaluate(e=>{e.scrollTop=7*60});
 await page.getByText('拖拽自动滚动验收',{exact:true}).first().scrollIntoViewIfNeeded();
 const event=await page.getByText('拖拽自动滚动验收',{exact:true}).first().boundingBox();
 const area=await target.boundingBox();
 if(!event||!area)throw new Error('Calendar drag target missing');
 const before=await target.evaluate(e=>e.scrollTop);
 await page.mouse.move(event.x+event.width/2,event.y+10);
 await page.mouse.down();
 await page.mouse.move(area.x+area.width/2,area.y+area.height-8,{steps:20});
 await page.waitForTimeout(1200);
 const after=await target.evaluate(e=>e.scrollTop);
 await page.mouse.up();
 if(after<=before+10)throw new Error('Time-axis failed to continuously auto-scroll during drag: '+before+' -> '+after);
 console.log('PASS: actual day-view drag auto-scrolled time axis',before,'->',after);
 await page.getByRole('button',{name:'月',exact:true}).click();
 await page.getByRole('button',{name:'下一时段',exact:true}).click();
 await page.getByRole('button',{name:'下一时段',exact:true}).click();
 const bounds=await page.locator('.canvas').evaluate(e=>({height:e.clientHeight,scroll:e.scrollHeight}));
 if(bounds.scroll>bounds.height+5)throw new Error('Month view exceeds available height: '+JSON.stringify(bounds));
 console.log('PASS: six-week month fits available canvas height',bounds);
}finally{await app.close()}
