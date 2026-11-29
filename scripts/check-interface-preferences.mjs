import { _electron as electron, expect } from '@playwright/test';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
const profile=resolve('.local/interface-check-'+randomUUID());
const launch=()=>electron.launch({args:[resolve('apps/desktop')],env:{...process.env,A_USER_DATA:profile},timeout:30000});
let app=await launch();
try {
 const page=await app.firstWindow();
 await expect(page.getByRole('button',{name:'Today',exact:true})).toBeVisible({timeout:30000});
 await expect(page.locator('.sidebar .brand-mark')).toHaveCount(0);
 await page.getByRole('button',{name:'日历',exact:true}).first().click({button:'right'});
 await page.getByRole('button',{name:'删除入口',exact:true}).click();
 await expect(page.getByRole('navigation',{name:'快捷入口'}).getByText('日历',{exact:true})).toHaveCount(0);
 await page.getByRole('button',{name:'设置',exact:true}).click();
 await page.locator('.settings-navigation').getByRole('button',{name:'界面',exact:true}).click();
 await page.locator('.shortcut-setting').filter({hasText:'日历'}).getByRole('button',{name:'重新添加'}).click();
 await page.getByRole('dialog').getByLabel('关闭',{exact:true}).click();
 const nav=page.getByRole('navigation',{name:'快捷入口'});
 await expect(nav.getByRole('button',{name:'日历',exact:true})).toBeVisible();
 await nav.getByRole('button',{name:'数据面板',exact:true}).dragTo(nav.getByRole('button',{name:'Today',exact:true}));
 await expect(nav.getByRole('button').first()).toHaveText('数据面板');
 await page.waitForTimeout(500);
 await app.close();
 app=await launch();
 const restored=await app.firstWindow();
 await expect(restored.getByRole('navigation',{name:'快捷入口'}).getByRole('button').first()).toHaveText('数据面板',{timeout:30000});
 await expect(restored.locator('.topbar .document-top-actions')).toBeVisible();
 console.log('PASS: sidebar branding removed, shortcut context removal/restoration, drag ordering, persistent restart, document actions in topbar');
}finally{await app.close()}
