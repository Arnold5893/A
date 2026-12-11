import {expect,type Page} from '@playwright/test';
export async function openLocalWorkspace(page:Page){await expect(page.getByRole('button',{name:'Today',exact:true})).toBeVisible({timeout:30000});}
