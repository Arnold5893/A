import { expect, type Page } from '@playwright/test';
export async function openEmailLogin(page:Page){
 const email=page.getByLabel('邮箱',{exact:true});
 const workspace=page.getByRole('button',{name:'Today',exact:true});
 const connection=page.getByRole('button',{name:'邮箱登录 / 服务设置',exact:true});
 await expect(email.or(workspace).or(connection).first()).toBeVisible({timeout:30000});
 if(await email.isVisible())return;
 if(await connection.isVisible()){await connection.click();return;}
 await page.locator('.sidebar-bottom').getByRole('button',{name:/^设置/}).click();
 await page.getByRole('button',{name:'账户',exact:true}).click();
 await page.getByRole('button',{name:'切换账户 / 邮箱登录',exact:true}).click();
 await expect(email).toBeVisible();
}
