import {test,expect} from '@playwright/test';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {resolve} from 'node:path';
import {launchApp} from './launch';
import {openLocalWorkspace} from './auth';

test('设置关于显示真实桌面版本，并在开发环境明确禁用自动更新',async()=>{
  const dir=resolve(`.local/about-${randomUUID()}`);await mkdir(dir,{recursive:true});await writeFile(resolve(dir,'config.json'),JSON.stringify({serverUrl:'http://localhost:3101'}));
  const app=await launchApp({userData:dir});
  try{
    const page=await app.firstWindow();await openLocalWorkspace(page);
    const desktop=JSON.parse(await readFile(resolve('apps/desktop/package.json'),'utf8')) as {version:string};
    await page.keyboard.press('F1');
    const modal=page.locator('.settings-modal');await expect(modal).toBeVisible();
    await modal.getByRole('button',{name:'关于',exact:true}).click();
    await expect(modal.getByRole('heading',{name:'自动更新',exact:true})).toBeVisible();
    await expect(modal).toContainText(`桌面版 ${desktop.version}`);
    await expect(modal.getByText('开发环境不检查更新。',{exact:true})).toBeVisible();
    await expect(modal.getByRole('button',{name:'检查更新',exact:true})).toBeDisabled();
    await expect(modal.getByRole('button',{name:'立即重启更新',exact:true})).toHaveCount(0);
  }finally{await app.close();}
});
