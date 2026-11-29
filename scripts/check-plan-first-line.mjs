import { _electron as electron, expect } from '@playwright/test';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
const app=await electron.launch({args:[resolve('apps/desktop')],env:{...process.env,A_USER_DATA:resolve('.local/plan-first-line-'+randomUUID())}});
try{
 const page=await app.firstWindow();await expect(page.getByRole('button',{name:'Today',exact:true})).toBeVisible({timeout:30000});
 await page.evaluate(async()=>{const request=async(op,input)=>(await window.aDesktop.request(op,input)).data;const b=await request('bootstrap');await request('createNode',{kind:'document',parentId:b.nodes.find(n=>n.kind==='folder'&&n.title==='文档').id,title:'首行对照普通文档',useFolderTemplate:false});await request('createNode',{kind:'document',parentId:b.settings.dailyPlanFolderId,title:'首行对照每日计划'});});
 await page.reload();await expect(page.getByRole('button',{name:'Today',exact:true})).toBeVisible();
 const open=async title=>{await page.keyboard.press('Control+k');await page.getByRole('button',{name:title,exact:true}).click();await expect(page.getByLabel('文档标题',{exact:true})).toHaveValue(title);await expect(page.getByLabel('文档正文',{exact:true})).toBeVisible();};
 const measure=()=>page.evaluate(()=>{const title=document.querySelector('.page-title').getBoundingClientRect();const body=document.querySelector('.prose-editor');const p=body.querySelector(':scope > p').getBoundingClientRect();return {offset:p.top-title.bottom,blocks:[...body.children].map(el=>({type:el.getAttribute('data-type')||el.tagName,height:el.getBoundingClientRect().height,top:el.getBoundingClientRect().top-title.bottom}))};});
 await open('首行对照普通文档');const plain=await measure();
 await open('首行对照每日计划');const plan=await measure();console.log('First-line offsets:',JSON.stringify({plain,plan}));
 await page.screenshot({path:'docs/screenshots/plan-first-line.png'});
 expect(Math.abs(plan.offset-plain.offset),'empty daily template must not push first writing line down').toBeLessThanOrEqual(2);
 await page.getByLabel('文档正文',{exact:true}).locator(':scope > p').click({button:'right'});
 await expect(page.getByRole('button',{name:'删除待办组',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'新建事项',exact:true}).click();
 await expect(page.getByLabel('事项名称',{exact:true})).toBeVisible();
 await page.getByLabel('事项名称',{exact:true}).fill('保留真实参与记录');await page.getByLabel('事项名称',{exact:true}).press('Tab');
 expect(await page.locator('.record-group').evaluate(el=>el.getBoundingClientRect().height)).toBeGreaterThan(0);
 const title=page.getByLabel('文档标题',{exact:true});await title.focus();await title.press('End');await title.press('Enter');await expect(page.getByLabel('文档正文',{exact:true})).toBeFocused();await page.keyboard.type('first line remains editable');await page.keyboard.press('Control+s');await expect(page.getByText('已保存',{exact:true})).toBeVisible();
 console.log('PASS: empty daily record group preserves data and has no blank space before first text line; title Enter and writing/save work');
}finally{await app.close();}
