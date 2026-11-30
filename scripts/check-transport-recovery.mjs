import { _electron as electron, expect } from '@playwright/test';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
const app=await electron.launch({args:[resolve('apps/desktop')],env:{...process.env,A_USER_DATA:resolve('.local/transport-recovery-'+randomUUID())}});
try{
 const page=await app.firstWindow();await expect(page.getByRole('button',{name:'Today',exact:true})).toBeVisible({timeout:30000});
 await app.evaluate(()=>{const original=globalThis.fetch;globalThis.__transportOriginal=original;globalThis.__faultCalls={reads:0,writes:0};globalThis.fetch=async(url,init)=>{if(String(url).endsWith('/api/v1/bootstrap')){const call=++globalThis.__faultCalls.reads;if(call===1)return new Response('{}',{status:503});if(call<=3)throw new TypeError('fetch failed',{cause:{code:call===2?'ECONNRESET':'ECONNREFUSED'}});}if(String(url).endsWith('/api/v1/nodes')&&init.method==='POST'){globalThis.__faultCalls.writes++;throw new TypeError('fetch failed',{cause:{code:'ECONNRESET'}});}return original(url,init);};});
 const data=await page.evaluate(async()=>(await window.aDesktop.request('bootstrap')).data);if(!data.nodes.length)throw new Error('Real bootstrap did not recover');
 const failed=await page.evaluate(async()=>{try{await window.aDesktop.request('createNode',{kind:'document',title:'must not retry'});return false;}catch(error){return error.message.includes('操作结果尚未确认');}});if(!failed)throw new Error('Uncertain write must be reported');
 const calls=await app.evaluate(()=>{globalThis.fetch=globalThis.__transportOriginal;return globalThis.__faultCalls;});
 if(calls.reads!==4||calls.writes!==1)throw new Error(JSON.stringify(calls));
 await page.getByRole('button',{name:'总记录',exact:true}).click();await expect(page.locator('.record-table')).toBeVisible();
 console.log('PASS: actual desktop read recovered after 503, ECONNRESET and ECONNREFUSED, real records still load, write was attempted once');
}finally{await app.close();}
