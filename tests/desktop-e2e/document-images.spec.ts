import { test, expect, _electron as electron } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { openLocalWorkspace } from './auth';

const png = 'iVBORw0KGgoAAAANSUhEUgAAACgAAAAeCAIAAADRv8uKAAAAK0lEQVR4nO3NMQ0AAAgDsElGClKQiAw4mvRvqudExGKxWCwWi8VisVj8N14ah+lqjfdamwAAAABJRU5ErkJggg==';
test('每日计划与普通文档均支持图片，粘贴拖入、撤销、保存重开', async () => {

  const dir = resolve(`.local/images-${randomUUID()}`); await mkdir(dir,{recursive:true});
  await writeFile(resolve(dir,'config.json'),JSON.stringify({serverUrl:'http://localhost:3101'}));
  const app = await electron.launch({args:[resolve('apps/desktop')],env:{...process.env,A_USER_DATA:dir}});
  try {
    const page = await app.firstWindow(); await openLocalWorkspace(page);

    const images = page.locator('.prose-editor img.document-image');
    const save = async () => { await page.keyboard.press('Control+s'); await expect(page.getByText('已保存',{exact:true})).toBeVisible(); };
    const resize = async () => {
      await images.first().click();
      const imageBox=(await images.first().boundingBox())!;
      const grip=page.getByRole('button',{name:'等比例缩放图片'}).first();await expect(grip).toBeVisible();
      await expect(grip).toHaveCSS('background-color','rgba(0, 0, 0, 0)');await expect(grip).toHaveCSS('border-top-width','0px');
      const box=(await grip.boundingBox())!;
      await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();
      await page.mouse.move(box.x+box.width/2+200-imageBox.width,box.y+box.height/2+80,{steps:5});await page.mouse.up();
      await expect.poll(async()=>Math.round((await images.first().boundingBox())!.width)).toBe(200);
      expect((await images.first().boundingBox())!.height).toBeCloseTo(150,0);
      await page.keyboard.press('Control+z');await expect.poll(async()=>Math.round((await images.first().boundingBox())!.width)).toBe(40);
      await page.keyboard.press('Control+y');await expect.poll(async()=>Math.round((await images.first().boundingBox())!.width)).toBe(200);
    };
    await expect(page.getByRole('button',{name:'插入图片',exact:true})).toHaveCount(0);
    await page.getByLabel('选择图片').setInputFiles({name:'每日图片.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
    await expect(images).toHaveCount(1); await resize(); await save();
    await page.reload(); await expect(images).toHaveCount(1);
    await expect.poll(async()=>Math.round((await images.first().boundingBox())!.width)).toBe(200);
    expect(await images.first().evaluate((el:HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);

    await page.keyboard.press('Control+n'); await expect(page.getByLabel('文档标题')).toHaveValue('未命名');
    await page.getByLabel('文档标题').fill('图片保存验收'); await page.getByLabel('文档标题').press('Enter');
    await page.getByLabel('文档正文').click({button:'right'});
    await page.getByRole('menuitem',{name:'插入',exact:true}).hover();const chooser = page.waitForEvent('filechooser'); await page.getByRole('menuitem',{name:'图片',exact:true}).click();
    await (await chooser).setFiles({name:'正文图片.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
    await expect(images).toHaveCount(1);
    await resize();
    for (const type of ['paste','drop']) {
      await page.getByLabel('文档正文').evaluate((el,{type,png}) => {
        const transfer = new DataTransfer(); transfer.items.add(new File([Uint8Array.from(atob(png), c=>c.charCodeAt(0))],`${type}.png`,{type:'image/png'}));
        const rect = el.getBoundingClientRect();
        el.dispatchEvent(type==='paste' ? new ClipboardEvent('paste',{clipboardData:transfer,bubbles:true,cancelable:true}) : new DragEvent('drop',{dataTransfer:transfer,bubbles:true,cancelable:true,clientX:rect.left+10,clientY:rect.bottom-2}));
      },{type,png});
      await expect(images).toHaveCount(type==='paste'?2:3);
    }
    await page.keyboard.press('Control+z'); await expect(images).toHaveCount(2);
    await page.keyboard.press('Control+y'); await expect(images).toHaveCount(3); await save();
    await page.reload(); await expect(page.getByRole('button',{name:'Today',exact:true})).toBeVisible();
    await page.keyboard.press('Control+k'); await page.getByRole('button',{name:'图片保存验收',exact:true}).click();
    await expect(images).toHaveCount(3);
    await images.first().click(); await expect(images.first()).toHaveClass(/ProseMirror-selectednode/); await page.keyboard.press('Backspace'); await expect(images).toHaveCount(2); await save();
  } finally { await app.close(); }
});
