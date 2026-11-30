import { _electron as electron, expect } from '@playwright/test';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
const app=await electron.launch({args:[resolve('apps/desktop')],env:{...process.env,A_USER_DATA:resolve('.local/record-groups-'+randomUUID())}});
try{
 const page=await app.firstWindow();
 await expect(page.getByLabel('事项名称')).toHaveCount(3,{timeout:30000});
 // Existing groups remain supported; the insertion menu no longer creates new record groups.
 await page.evaluate(async()=>{const b=(await window.aDesktop.request('bootstrap')).data;const name=document.querySelector('[aria-label="文档标题"]').value;const node=b.nodes.find(n=>n.title===name);const doc=(await window.aDesktop.request('document',{id:node.id})).data;const content=structuredClone(doc.content);content.content.splice(content.content.length-1,0,{type:'recordGroup',attrs:{nodeId:crypto.randomUUID(),groupId:crypto.randomUUID(),presentation:'todo'},content:[]});await window.aDesktop.request('saveDocument',{id:node.id,content,schemaVersion:1,expectedVersion:doc.version,clientMutationId:crypto.randomUUID()});});
 await page.reload();
 await expect(page.locator('.record-group')).toHaveCount(2);
 const second=page.locator('.record-group').last();
 await page.locator('.prose-editor > p').last().click({button:'right'});
 await page.getByRole('button',{name:'新建事项',exact:true}).click();
 await second.locator('.task-title').last().fill('独立组事项');
 await second.locator('.task-title').last().press('Tab');
 await expect(second.locator('.task-title')).toHaveCount(1);
 await expect(page.locator('.record-group').first().locator('.task-title')).toHaveCount(3);
 await second.getByRole('button',{name:'切换为表格',exact:true}).click();
 await expect(second).toHaveClass(/as-table/);
 await second.getByRole('button',{name:'在右侧新增列',exact:true}).click();
 await page.getByRole('button',{name:'标签',exact:true}).click();
 await expect(second.getByLabel('标签',{exact:true})).toHaveCount(1);
 await second.getByLabel('标签',{exact:true}).fill('真实标签');
 await second.getByRole('button',{name:'在下方新增行',exact:true}).click();
 await expect(second.locator('.task-title')).toHaveCount(2);
 await second.locator('.group-task-table tbody tr').last().locator('.title-cell input').press('Enter');
 await expect(second.locator('.task-title')).toHaveCount(1);
 await expect(page.locator('.record-group').first().locator('.task-title')).toHaveCount(3);
 console.log('PASS: independent groups, no duplicate tasks on table toggle, typed table column and edge row, empty task Enter returns to prose');
}finally{await app.close()}
