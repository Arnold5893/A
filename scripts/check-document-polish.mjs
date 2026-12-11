import { _electron as electron, expect } from '@playwright/test';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
const app=await electron.launch({args:[resolve('apps/desktop')],env:{...process.env,A_USER_DATA:resolve('.local/document-polish-'+randomUUID())}});
try{
 const page=await app.firstWindow();await expect(page.getByRole('button',{name:'Today',exact:true})).toBeVisible({timeout:30000});
 await page.locator('.file-tree .tree-label').filter({hasText:'文档'}).first().click();
 await page.getByRole('button',{name:'列表',exact:true}).click();
 const add=page.locator('.folder-list-item.new');await expect(add).toHaveText('+ 新文档');
 if(await add.evaluate(el=>getComputedStyle(el).borderBottomWidth)!=='0px')throw new Error('List new document still has underline');
 await add.click();await expect(page.getByLabel('文档正文',{exact:true})).toBeVisible();
 await page.getByRole('main').getByRole('button',{name:'文档菜单',exact:true}).click();
 for(const name of ['复制文档','保存为模板','更新原模板','排列内容块'])await expect(page.getByRole('button',{name,exact:true})).toHaveCount(0);
 await expect(page.getByRole('button',{name:'导出 Markdown',exact:true})).toBeVisible();await page.keyboard.press('Escape');
 const body=page.getByLabel('文档正文',{exact:true});await body.click({button:'right',position:{x:60,y:20}});await page.getByRole('button',{name:'表格',exact:true}).click();
 const table=page.locator('.edge-table table');await expect(table).toBeVisible();
 await table.locator('td p').first().click();await page.keyboard.type('retained cell');
 const row=page.locator('.edge-table .table-edge-row'),column=page.locator('.edge-table .table-edge-column');
 const tableBox=await table.boundingBox(),rowBox=await row.boundingBox(),columnBox=await column.boundingBox();
 if(Math.abs(rowBox.y-(tableBox.y+tableBox.height))>1||Math.abs(columnBox.x-(tableBox.x+tableBox.width))>1)throw new Error('Gap between table and edge controls '+JSON.stringify({tableBox,rowBox,columnBox}));
 await row.hover();await page.screenshot({path:'.local/notes/screenshots/table-edge-flush.png'});await row.click();await expect(table.locator('tr')).toHaveCount(4);
 await column.click();await expect(table.locator('tr').first().locator('th,td')).toHaveCount(4);
 await expect(table).toContainText('retained cell');await page.keyboard.press('Control+s');await expect(page.getByText('已保存',{exact:true})).toBeVisible();
 console.log('PASS: list new label and no underline, removed document actions, export kept, table edges flush, add row/column preserves content and saves');
}finally{await app.close();}
