import {test,expect} from '@playwright/test';
import {launchApp} from './launch';
import {randomUUID} from 'node:crypto';
import {mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {openLocalWorkspace} from './auth';

/** Obsidian 式的行内语法：符号在按下的那一刻就被替换，正文里不出现 `**`、`==`。 */
test('正文按 Obsidian 的方式实时转换 Markdown 语法',async()=>{
 const dir=resolve('.local/md-input-'+randomUUID());await mkdir(dir,{recursive:true});
 const app=await launchApp({userData:dir});
 try{
  const page=await app.firstWindow();await openLocalWorkspace(page);
  await page.locator('.file-tree').getByText('每日计划',{exact:true}).click();
  const body=page.getByLabel('文档正文',{exact:true});
  const text=()=>body.evaluate((element)=>element.textContent??'');
  await body.click();
  await page.keyboard.press('Control+End');await page.keyboard.press('Enter');

  // 粗体：写完闭合符号后在同一行继续输入，后面的字不再是粗体。
  await page.keyboard.type('**粗体**后面');
  await expect(body.locator('p strong').last()).toHaveText('粗体');
  await expect.poll(text).toContain('粗体后面');
  expect(await text()).not.toContain('*');
  // 中文里不需要空格分隔，句中的加粗同样生效。
  await page.keyboard.type('，这是**重点**内容。');
  await expect(body.locator('p strong').last()).toHaveText('重点');
  await expect.poll(text).toContain('这是重点内容。');
  await page.keyboard.press('Enter');

  // 高亮：成对写法与 Obsidian 一致，写成之后继续输入是普通文字。
  await page.keyboard.type('==高亮==继续');
  await expect(body.locator('p mark').last()).toHaveText('高亮');
  await expect.poll(text).toContain('高亮继续');
  expect(await text()).not.toContain('=');
  await page.keyboard.press('Enter');

  // 没有闭合的符号就是普通文字，任何位置输入的等号都不能被吃掉。
  await page.keyboard.type('==未闭合');
  await expect(body.locator('p').last()).toHaveText('==未闭合');
  await expect(body.locator('p').last().locator('mark')).toHaveCount(0);
  await page.keyboard.press('Enter');

  await page.keyboard.type('a = b 与 1 == 1 原样保留');
  await expect(body.locator('p').last()).toHaveText('a = b 与 1 == 1 原样保留');
  await expect(body.locator('p').last().locator('mark')).toHaveCount(0);
  await page.keyboard.press('Enter');

  await page.keyboard.type('==');
  await expect(body.locator('p').last()).toHaveText('==');
  await page.keyboard.press('Enter');

  await page.keyboard.type('~~删除线~~尾巴');
  await expect(body.locator('p s').last()).toHaveText('删除线');
  await expect.poll(text).toContain('删除线尾巴');
  await page.keyboard.press('Enter');

  await page.keyboard.type('*斜体*尾巴');
  await expect(body.locator('p em').last()).toHaveText('斜体');
  await page.keyboard.press('Enter');

  await page.keyboard.type('见 [文档](https://a.example/x)');
  await expect(body.locator('a[href="https://a.example/x"]')).toHaveText('文档');
  await page.keyboard.press('Enter');

  // `- [ ] ` 变复选框，回车在下一行再来一个，点击可勾选。
  await page.keyboard.type('- [ ] 待办一');
  const list=body.locator('ul[data-type=taskList]');
  await expect(list.locator('li')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await page.keyboard.type('待办二');
  await expect(list.locator('li')).toHaveCount(2);
  await expect(list.locator('li').first()).toHaveAttribute('data-checked','false');
  await list.locator('input[type=checkbox]').first().click();
  await expect(list.locator('li').first()).toHaveAttribute('data-checked','true');
  // 已经在复选框项里再写一遍 `- [x]`，应当只改勾选、不留下符号。
  await page.keyboard.press('Enter');
  await page.keyboard.type('- [x] 已勾选');
  await expect(list.locator('li')).toHaveCount(3);
  await expect(list.locator('li').nth(2)).toHaveAttribute('data-checked','true');
  await expect(list.locator('li').nth(2).locator('p')).toHaveText('已勾选');
  await page.keyboard.press('Enter');await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');

  // 删除不留残渣：退格删掉整段文字后继续输入，不会再把格式带回来。
  await page.keyboard.press('Control+End');await page.keyboard.press('Enter');
  await page.keyboard.type('==删除我==');
  const lastParagraph=body.locator('p').last();
  await expect(lastParagraph.locator('mark')).toHaveText('删除我');
  for(let i=0;i<3;i++)await page.keyboard.press('Backspace');
  await expect(lastParagraph).toHaveText('');
  await page.keyboard.type('之后');
  await expect(lastParagraph).toHaveText('之后');
  await expect(lastParagraph.locator('mark')).toHaveCount(0);

  await page.keyboard.press('Control+s');await expect(page.getByText('已保存',{exact:true})).toBeVisible();

  // 保存的是格式而不是符号：重新加载后仍然是排版结果。
  await page.reload();
  const reloaded=page.getByLabel('文档正文',{exact:true});
  await expect(reloaded.locator('mark').first()).toHaveText('高亮');
  await expect(reloaded.locator('strong').first()).toHaveText('粗体');
  await expect(reloaded.locator('ul[data-type=taskList] li')).toHaveCount(3);
  const reloadedText=await reloaded.evaluate((element)=>element.textContent??'');
  expect(reloadedText).toContain('高亮继续');
  expect(reloadedText).toContain('删除线尾巴');
  expect(reloadedText).toContain('==未闭合');
  expect(reloadedText).toContain('a = b 与 1 == 1 原样保留');
  expect(reloadedText).not.toContain('**');
 }finally{await app.close();}
});
