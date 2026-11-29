import { expect, type Page } from '@playwright/test';
export async function openEmailLogin(page:Page){
 const email=page.getByLabel('邮箱',{exact:true});
 const workspace=page.getByRole('button',{name:'Today',exact:true});
 const connection=page.getByRole('button',{name:'邮箱登录 / 服务设置',exact:true});
 await expect(email.or(workspace).or(connection).first()).toBeVisible({timeout:30000});
 if(await email.isVisible())return;
 if(await connection.isVisible()){await connection.click();return;}
 await page.locator('.account-button').click();
 await page.getByRole('button',{name:'退出登录',exact:true}).click();
 await expect(email).toBeVisible();
}
