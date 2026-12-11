process.env.ALLOW_LEGACY_PRIVATE_API='true';
process.env.ALLOW_PASSWORD_AUTH='true';
import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { BootstrapDTO, DocumentDTO, EditorNode, TaskDTO } from '../../packages/contracts/index.js';
let app:FastifyInstance,token:string;
async function request<T>(method:'GET'|'POST'|'PATCH'|'PUT'|'DELETE',path:string,body?:unknown){
 const response=await app.inject({method,url:'/api/v1'+path,headers:{authorization:`Bearer ${token}`,...(body===undefined?{}:{'content-type':'application/json'})},...(body===undefined?{}:{payload:JSON.stringify(body)})});
 const bodyResult:{data:T;error?:{code:string}}=response.json();return {status:response.statusCode,...bodyResult};
}
beforeAll(async()=>{
 const url=process.env.TEST_DATABASE_URL??'postgresql://daylight:daylight_local@localhost:5432/daylight_test';if(!new URL(url).pathname.endsWith('_test'))throw Error('Only test databases are allowed');
 process.env.DATABASE_URL=url;process.env.BETTER_AUTH_SECRET='test-only-secret-at-least-32-characters-long';process.env.BETTER_AUTH_URL='http://localhost:3001';
 const {buildServer}=await import('../../apps/api/src/server.js');app=await buildServer();await app.ready();
 const response=await app.inject({method:'POST',url:'/api/auth/sign-up/email',headers:{'content-type':'application/json',origin:'http://localhost:3001'},payload:JSON.stringify({email:`habit-toggle-${randomUUID()}@example.com`,password:'Test-password-123',name:'习惯开关联动测试',timezone:'Asia/Shanghai'})});expect(response.statusCode,response.body).toBe(200);token=String(response.headers['set-auth-token']);
 await request('GET','/bootstrap');
},30000);
afterAll(async()=>{await app?.close();const {db}=await import('../../apps/api/src/db/index.js');await db.$disconnect();});
describe.sequential('习惯开关的引用与事实保留',()=>{
 it('关闭只移除当前计划引用，重开复用身份、完成、用时；其他来源保持可见',async()=>{
  const id=(await request<{documentId:string}>('POST','/daily-plans/ensure',{date:'2096-03-08'})).data.documentId;
  let doc=(await request<DocumentDTO>('GET',`/documents/${id}`)).data;const habits=doc.tasks.filter(t=>t.habitId),habit=habits[0];expect(habits).toHaveLength(3);
  await request('PATCH',`/tasks/${habit.id}`,{expectedVersion:habit.version,completed:true,progressPercent:35,reflection:'保留原记录'});
  await request('POST',`/tasks/${habit.id}/time-entries`,{durationSeconds:1200,note:'保留这一段'});
  doc=(await request<DocumentDTO>('GET',`/documents/${id}`)).data;
  const normal=(await request<TaskDTO>('POST','/tasks',{documentId:id,groupId:doc.groups[0].id,expectedDocumentVersion:doc.version,title:'普通事项保留'})).data;
  const boot=(await request<BootstrapDTO>('GET','/bootstrap')).data,folder=boot.nodes.find(n=>n.kind==='folder'&&n.title==='文档')!;
  const other={id:(await request<{documentId:string}>('POST','/daily-plans/ensure',{date:'2096-03-10',folderId:folder.id})).data.documentId};await request('PATCH',`/documents/${other.id}/settings`,{includeHabits:false});
  const groupId=randomUUID();let otherDoc=(await request<DocumentDTO>('GET',`/documents/${other.id}`)).data;
  await request('PUT',`/documents/${other.id}/content`,{content:{type:'doc',content:[{type:'recordGroup',attrs:{nodeId:randomUUID(),groupId,presentation:'todo'},content:[]},{type:'paragraph'}]},schemaVersion:1,expectedVersion:otherDoc.version,clientMutationId:randomUUID()});
  otherDoc=(await request<DocumentDTO>('GET',`/documents/${other.id}`)).data;
  await request('POST',`/documents/${other.id}/reference-task`,{taskId:habit.id,groupId,expectedDocumentVersion:otherDoc.version});
  await request('PATCH',`/nodes/${other.id}/connections`,{calendar:true,records:true});
  expect((await request('PATCH',`/documents/${id}/settings`,{includeHabits:false})).status).toBe(200);
  doc=(await request<DocumentDTO>('GET',`/documents/${id}`)).data;expect(doc.includeHabits).toBe(false);expect(doc.tasks.map(t=>t.id)).toEqual([normal.id]);
  expect((await request<DocumentDTO>('GET',`/documents/${other.id}`)).data.tasks.map(t=>t.id)).toEqual([habit.id]);
  expect((await request<TaskDTO[]>('GET','/records')).data.some(t=>t.id===habit.id)).toBe(true);
  const fact=(await request<TaskDTO>('GET',`/tasks/${habit.id}`)).data;expect(fact).toMatchObject({completed:true,progressPercent:35,reflection:'保留原记录',actualSeconds:1200});expect(fact.entries?.[0]?.note).toBe('保留这一段');
  await request('POST',`/documents/${id}/habits/ensure`,{});expect((await request<DocumentDTO>('GET',`/documents/${id}`)).data.tasks).toHaveLength(1);
  await Promise.all(Array.from({length:3},()=>request('PATCH',`/documents/${id}/settings`,{includeHabits:true})));
  doc=(await request<DocumentDTO>('GET',`/documents/${id}`)).data;expect(doc.tasks.filter(t=>t.habitId).map(t=>t.id).sort()).toEqual(habits.map(t=>t.id).sort());expect(doc.tasks).toHaveLength(4);expect(doc.tasks.find(t=>t.id===habit.id)?.actualSeconds).toBe(1200);
 });
 it('普通文档不提供加入能力，误调用必须明确失败并回滚设置',async()=>{
  const boot=(await request<BootstrapDTO>('GET','/bootstrap')).data;const folder=boot.nodes.find(n=>n.kind==='folder'&&n.title==='文档')!;
  const id=(await request<{id:string}>('POST','/nodes',{kind:'document',parentId:folder.id})).data.id;
  const result=await request('PATCH',`/documents/${id}/settings`,{includeHabits:true});expect(result.status).toBe(400);expect(result.error?.code).toBe('NOT_DAILY_PLAN');expect((await request<DocumentDTO>('GET',`/documents/${id}`)).data.includeHabits).toBe(false);
 });
 it('手动移除的当日习惯和全局 suppression 不因开关而补回；普通正文保留',async()=>{
  const id=(await request<{documentId:string}>('POST','/daily-plans/ensure',{date:'2096-03-09'})).data.documentId;
  const doc=(await request<DocumentDTO>('GET',`/documents/${id}`)).data,[removed,suppressed]=doc.tasks;
  const content=structuredClone(doc.content);const prune=(node:EditorNode)=>{if(node.content)node.content=node.content.filter(child=>child.attrs?.taskId!==removed.id);for(const child of node.content??[])prune(child);};prune(content);content.content!.push({type:'paragraph',content:[{type:'text',text:'普通正文不变'}]});
  await request('PUT',`/documents/${id}/content`,{content,schemaVersion:1,expectedVersion:doc.version,clientMutationId:randomUUID()});await request('DELETE',`/tasks/${suppressed.id}`);
  await request('PATCH',`/documents/${id}/settings`,{includeHabits:false});await request('PATCH',`/documents/${id}/settings`,{includeHabits:true});
  const after=(await request<DocumentDTO>('GET',`/documents/${id}`)).data;expect(after.tasks.filter(t=>t.habitId)).toHaveLength(1);expect(after.tasks.some(t=>[removed.id,suppressed.id].includes(t.id))).toBe(false);expect(JSON.stringify(after.content)).toContain('普通正文不变');expect((await request<TaskDTO>('GET',`/tasks/${removed.id}`)).status).toBe(404);
 });
});
