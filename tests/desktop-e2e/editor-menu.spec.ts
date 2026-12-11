import {test,expect} from '@playwright/test';
import {launchApp} from './launch';
import {randomUUID} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {openLocalWorkspace} from './auth';

test('分类菜单保留选区：格式、六级标题、标注及原生剪贴板',async()=>{

  const dir=resolve(`.local/editor-menu-${randomUUID()}`);await mkdir(dir,{recursive:true});await writeFile(resolve(dir,'config.json'),JSON.stringify({serverUrl:'http://localhost:3101'}));
  const app=await launchApp({userData:dir});
  try{
    await app.evaluate(async({clipboard,ClipboardItem})=>{const items=await clipboard.read();(globalThis as typeof globalThis & {__aEditorMenuClipboardSnapshot?:Electron.ClipboardItem[]}).__aEditorMenuClipboardSnapshot=await Promise.all(items.filter(item=>item.types.length>0).map(async item=>new ClipboardItem(Object.fromEntries(await Promise.all(item.types.map(async type=>[type,await item.getType(type)]))))));});
    const page=await app.firstWindow();await openLocalWorkspace(page);await expect(page.getByLabel('文档标题')).toBeVisible();
    await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1280,900));
    await page.keyboard.press('Control+n');await expect(page.getByLabel('文档标题')).toHaveValue('未命名');await page.getByLabel('文档标题').fill('菜单交互验收');await page.getByLabel('文档标题').press('Enter');
    const body=page.getByLabel('文档正文'),menu=page.locator('.editor-context-menu');
    const open=async()=>{await body.click({button:'right',position:{x:25,y:12}});await expect(menu).toBeVisible();};
    const choose=async(group:string,item:string)=>{await open();await menu.getByRole('menuitem',{name:group,exact:true}).hover();await page.getByRole('menu',{name:group,exact:true}).getByRole('menuitem',{name:item,exact:true}).click();};
    await body.pressSequentially('需要格式的内容');await body.press('Control+a');
    await open();await expect(menu).toHaveCSS('width','176px');await expect(menu).toHaveCSS('background-color','rgb(253, 253, 253)');await expect(menu).toHaveCSS('scrollbar-width','none');await expect(menu.getByRole('menuitem',{name:'文本格式',exact:true})).toBeVisible();await expect(menu.getByRole('menuitem',{name:'段落设置',exact:true})).toBeVisible();await expect(menu.getByRole('menuitem',{name:'插入',exact:true})).toBeVisible();await expect(menu.getByRole('menuitem',{name:'图片',exact:true})).toHaveCount(0);expect(await menu.getByRole('menuitem',{name:'以纯文本形式粘贴',exact:true}).locator('.editor-menu-label').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);await page.keyboard.press('Escape');
    await choose('文本格式','加粗');await expect(body.locator('strong')).toHaveText('需要格式的内容');
    await choose('文本格式','高亮');await expect(body.locator('mark')).toHaveText('需要格式的内容');
    await choose('文本格式','倾斜');await expect(body.locator('em')).toHaveText('需要格式的内容');
    await choose('文本格式','删除线');await expect(body.locator('s')).toHaveText('需要格式的内容');
    await choose('段落设置','6级标题');await expect(body.locator('h6')).toHaveText('需要格式的内容');
    await body.press('Control+End');await body.press('Enter');await body.locator('p').last().click({button:'right'});await menu.getByRole('menuitem',{name:'插入',exact:true}).hover();await page.getByRole('menu',{name:'插入',exact:true}).getByRole('menuitem',{name:'标注',exact:true}).click();
    const callout=body.locator('.document-callout');await expect(callout).toHaveCount(1);await callout.locator('.callout-body p').click();await page.keyboard.type('这是标注正文');await callout.getByLabel('标注图标',{exact:true}).click();await expect(callout.locator('.callout-icon-picker').getByRole('button',{name:'关闭',exact:true})).toHaveCount(0);await page.getByLabel('文档标题').click();await expect(callout.locator('.callout-icon-picker')).toHaveCount(0);await callout.getByLabel('标注图标',{exact:true}).click();await callout.getByLabel('使用图标 📌',{exact:true}).click();await expect(callout.getByLabel('标注图标',{exact:true})).toHaveText('📌');
    await body.locator('h6').click();await choose('段落设置','引用');const quote=body.locator('blockquote');await expect(quote).toHaveCount(1);await expect(quote).toHaveCSS('border-left-width','0px');await expect(quote).toHaveCSS('background-color','rgba(0, 0, 0, 0)');const marker=await quote.evaluate(el=>{const style=getComputedStyle(el,'::before');return{content:style.content,width:parseFloat(style.width)};});expect(marker.content).toBe('""');expect(marker.width).toBeGreaterThan(0);
    await page.keyboard.press('Control+s');await expect(page.getByText('已保存',{exact:true})).toBeVisible();
    await page.keyboard.press('Control+n');await expect(body).toHaveText('');await body.click();await page.keyboard.type('剪切复制');
    await open();await menu.getByRole('menuitem',{name:'全选',exact:true}).click();await open();await menu.getByRole('menuitem',{name:'复制',exact:true}).click();
    await expect.poll(()=>app.evaluate(({clipboard})=>clipboard.readText())).toContain('剪切复制');
    await open();await menu.getByRole('menuitem',{name:'剪切',exact:true}).click();await expect(body).toHaveText('');
    await app.evaluate(async({clipboard,ClipboardItem})=>clipboard.write([new ClipboardItem({'text/plain':'带格式粘贴','text/html':'<p><strong>带格式粘贴</strong></p>'})]));await open();await menu.getByRole('menuitem',{name:'粘贴',exact:true}).click();await expect(body.locator('strong')).toHaveText('带格式粘贴');
    await page.keyboard.press('Control+n');await expect(body).toHaveText('');await app.evaluate(async({clipboard,ClipboardItem})=>clipboard.write([new ClipboardItem({'text/plain':'纯文本粘贴','text/html':'<p><strong>纯文本粘贴</strong></p>'})]));await open();await menu.getByRole('menuitem',{name:'以纯文本形式粘贴',exact:true}).click();await expect(body).toHaveText('纯文本粘贴');await expect(body.locator('strong')).toHaveCount(0);
    await page.keyboard.press('Control+n');await expect(page.getByLabel('文档标题')).toHaveValue('未命名');await expect(body).toHaveText('');
    await page.getByLabel('选择图片').setInputFiles({name:'剪贴板图片.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACgAAAAeCAIAAADRv8uKAAAAK0lEQVR4nO3NMQ0AAAgDsElGClKQiAw4mvRvqudExGKxWCwWi8VisVj8N14ah+lqjfdamwAAAABJRU5ErkJggg==','base64')});
    await expect(body.locator('img')).toHaveCount(1);await body.locator('img').click();await body.locator('img').click({button:'right'});await expect(menu.getByRole('menuitem',{name:'删除图片',exact:true})).toBeVisible();await menu.getByRole('menuitem',{name:'复制',exact:true}).click();
    await body.press('Control+End');await body.press('Enter');await body.locator('p').last().click({button:'right'});await menu.getByRole('menuitem',{name:'粘贴',exact:true}).click();await expect(body.locator('img')).toHaveCount(2);
    await page.reload();await expect(page.getByRole('button',{name:'Today',exact:true})).toBeVisible();await page.keyboard.press('Control+k');await page.getByRole('button',{name:'菜单交互验收',exact:true}).click();
    await expect(body.locator('h6 mark')).toHaveText('需要格式的内容');await expect(body.locator('.callout-body')).toContainText('这是标注正文');await expect(body.getByLabel('标注图标',{exact:true})).toHaveText('📌');
    await open();await menu.getByRole('menuitem',{name:'段落设置',exact:true}).hover();await page.screenshot({path:resolve('.local/editor-menu-preview.png')});
    const bounds=await page.getByRole('menu',{name:'段落设置',exact:true}).boundingBox();const viewport=page.viewportSize();if(bounds&&viewport){expect(bounds.x).toBeGreaterThanOrEqual(0);expect(bounds.y+bounds.height).toBeLessThanOrEqual(viewport.height);}
  }finally{try{await app.evaluate(async({clipboard})=>{const saved=(globalThis as typeof globalThis & {__aEditorMenuClipboardSnapshot?:Electron.ClipboardItem[]}).__aEditorMenuClipboardSnapshot;if(saved!==undefined){if(saved.length)await clipboard.write(saved);else await clipboard.clear();}});}finally{await app.close();}}
});
