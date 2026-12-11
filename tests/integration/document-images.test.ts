process.env.ALLOW_LEGACY_PRIVATE_API='true';
process.env.ALLOW_PASSWORD_AUTH='true';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { DocumentDTO } from '../../packages/contracts/index.js';
let app: FastifyInstance, token: string;
async function request<T>(method: 'GET'|'POST'|'PUT', path: string, body?: unknown) {
  const response = await app.inject({method,url:`/api/v1${path}`,headers:{authorization:`Bearer ${token}`,'content-type':'application/json'},...(body===undefined?{}:{payload:JSON.stringify(body)})});
  return {status:response.statusCode,...response.json() as {data:T;error?:{code:string}}};
}
beforeAll(async () => {
  const url = process.env.TEST_DATABASE_URL ?? 'postgresql://daylight:daylight_local@localhost:5432/daylight_test';
  if (!new URL(url).pathname.endsWith('_test')) throw new Error('Only test databases are allowed');
  process.env.DATABASE_URL=url;process.env.BETTER_AUTH_SECRET='test-only-secret-at-least-32-characters-long';process.env.BETTER_AUTH_URL='http://localhost:3001';
  const {buildServer}=await import('../../apps/api/src/server.js');app=await buildServer();await app.ready();
  const result=await app.inject({method:'POST',url:'/api/auth/sign-up/email',headers:{'content-type':'application/json',origin:'http://localhost:3001'},payload:JSON.stringify({email:`images-${randomUUID()}@example.com`,password:'Test-password-123',name:'图片验收',timezone:'Asia/Shanghai'})});
  expect(result.statusCode,result.body).toBe(200);token=String(result.headers['set-auth-token']);
  await request('GET','/bootstrap');
});
afterAll(async()=>{await app?.close();const {db}=await import('../../apps/api/src/db/index.js');await db.$disconnect();});

it('普通文档和每日计划保存重读图片，拒绝非法图片且原内容保持完整', async () => {
  const plain=(await request<{id:string}>('POST','/nodes',{kind:'document'})).data.id;
  const daily=(await request<{documentId:string}>('POST','/daily-plans/ensure',{date:'2097-12-05'})).data.documentId;
  const image={type:'image',attrs:{src:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',alt:'图片',width:240}};
  for (const id of [plain,daily]) {
    const original=(await request<DocumentDTO>('GET',`/documents/${id}`)).data;
    const content={...original.content,content:[...(original.content.content??[]),image]};
    const saved=await request<DocumentDTO>('PUT',`/documents/${id}/content`,{content,schemaVersion:1,expectedVersion:original.version,clientMutationId:randomUUID()});
    expect(saved.status,JSON.stringify(saved.error)).toBe(200);
    const loaded=(await request<DocumentDTO>('GET',`/documents/${id}`)).data;
    expect(loaded.content.content?.at(-1)).toMatchObject(image);expect(loaded.tasks.map(t=>t.id)).toEqual(original.tasks.map(t=>t.id));
    const invalid=await request('PUT',`/documents/${id}/content`,{content:{type:'doc',content:[{type:'image',attrs:{src:'file:///local.png'}}]},schemaVersion:1,expectedVersion:loaded.version,clientMutationId:randomUUID()});
    expect(invalid.status).toBe(400);expect(invalid.error?.code).toBe('BAD_IMAGE');
    expect((await request<DocumentDTO>('GET',`/documents/${id}`)).data.content).toEqual(loaded.content);
  }
});
