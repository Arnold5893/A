import { _electron as electron, expect } from '@playwright/test';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
const app=await electron.launch({args:[resolve('apps/desktop')],env:{...process.env,A_USER_DATA:resolve('.local/gallery-layout-'+randomUUID())}});
try{
 const page=await app.firstWindow();
 await expect(page.getByRole('button',{name:'Today',exact:true})).toBeVisible({timeout:30000});
 await page.evaluate(async()=>{const boot=(await window.aDesktop.request('bootstrap')).data;const folder=boot.nodes.find(n=>n.title==='每日计划'&&n.kind==='folder');await window.aDesktop.request('createNode',{kind:'document',parentId:folder.id,title:'Test',useFolderTemplate:false});});
 await page.reload();
 await page.locator('.file-tree .tree-label').filter({hasText:'每日计划'}).click();
 await expect(page.locator('.gallery-card')).toHaveCount(2);
 await expect(page.locator('.gallery-info small').first()).not.toBeEmpty();
 const sizes=await page.locator('.gallery-card').evaluateAll(cards=>cards.map(card=>{const c=card.getBoundingClientRect(),p=card.querySelector('.gallery-preview').getBoundingClientRect(),i=card.querySelector('.gallery-info').getBoundingClientRect();return{card:c.width,preview:p.width,info:i.width,height:c.height,previewHeight:p.height}}));
 for(const size of sizes)if(Math.abs(size.card-size.preview-2)>1||Math.abs(size.card-size.info-2)>1)throw new Error('Card content is not full width: '+JSON.stringify(sizes));
 if(new Set(sizes.map(s=>s.height)).size!==1)throw new Error('Unequal card heights');
 await page.screenshot({path:'docs/screenshots/gallery-layout-fixed.png'});
 console.log('PASS: full-width preview/info, equal card heights, date metadata visible',sizes);
}finally{await app.close()}
