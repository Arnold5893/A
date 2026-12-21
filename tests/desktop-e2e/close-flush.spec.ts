import {test,expect} from '@playwright/test';
import {launchApp} from './launch';
import {openLocalWorkspace} from './auth';
import {randomUUID} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

test('关闭窗口前刷新尚未到自动保存间隔的正文',async()=>{
  const dir=resolve(`.local/close-flush-${randomUUID()}`);await mkdir(dir,{recursive:true});await writeFile(resolve(dir,'config.json'),JSON.stringify({serverUrl:'http://localhost:3101'}));
  let app=await launchApp({userData:dir});
  try{
    let page=await app.firstWindow();await openLocalWorkspace(page);
    await page.getByRole('button',{name:'Today',exact:true}).click();
    await page.getByLabel('文档正文').waitFor();
    await page.keyboard.press('Control+n');
    await expect(page.getByLabel('文档标题')).toHaveValue('未命名');
    await page.getByLabel('文档标题').fill('关闭前刷盘验证');
    await page.getByLabel('文档标题').press('Enter');
    await expect.poll(()=>page.evaluate(async()=>{const boot=(await window.aDesktop!.request<{data:import('../../packages/contracts/index.js').BootstrapDTO}>('bootstrap')).data;return boot.nodes.some(node=>node.kind==='document'&&node.title==='关闭前刷盘验证');})).toBe(true);
    await page.getByLabel('文档正文').click();
    await page.keyboard.type('关闭前立即保存');
    // 不等待 700ms 自动保存，直接走真实窗口关闭路径；主进程应先让渲染层 flush。
    const closed=app.waitForEvent('close');
    await app.evaluate(({BrowserWindow})=>{BrowserWindow.getAllWindows()[0]?.close();});
    await closed;
    app=await launchApp({userData:dir});
    page=await app.firstWindow();await openLocalWorkspace(page);
    await page.keyboard.press('Control+k');
    await page.getByLabel('搜索私人空间').fill('关闭前刷盘验证');
    await page.locator('.search-results button').filter({hasText:'关闭前刷盘验证'}).click();
    await expect(page.getByLabel('文档正文')).toContainText('关闭前立即保存');
  }finally{
    await app.close().catch(()=>{});
  }
});
