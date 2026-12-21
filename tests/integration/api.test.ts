process.env.ALLOW_LEGACY_PRIVATE_API='true';
process.env.ALLOW_PASSWORD_AUTH='true';
import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { today } from '../../packages/date/index.js';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { BootstrapDTO, DocumentDTO, TaskDTO } from '../../packages/contracts/index.js';
import { API_VERSION } from '../../apps/api/src/version.js';
let app:FastifyInstance;
let ownerToken='';let friendToken='';let ownerId='';let friendEmail='';let docId='';let groupId='';let taskId='';let shareId='';
async function request<T>(method:'GET'|'POST'|'PATCH'|'PUT'|'DELETE',path:string,body?:unknown,token=ownerToken){const response=await app.inject({method,url:`/api/v1${path}`,headers:{authorization:`Bearer ${token}`,...(body===undefined?{}:{'content-type':'application/json'})},...(body===undefined?{}:{payload:JSON.stringify(body)})});const result=response.json();return{status:response.statusCode,data:result.data as T,error:result.error};}
beforeAll(async()=>{
 const url=process.env.TEST_DATABASE_URL??'postgresql://daylight:daylight_local@localhost:5432/daylight_test';if(!new URL(url).pathname.endsWith('_test'))throw new Error('集成测试只允许 *_test 数据库');process.env.DATABASE_URL=url;process.env.BETTER_AUTH_SECRET='test-only-secret-at-least-32-characters-long';process.env.BETTER_AUTH_URL='http://localhost:3001';
 const {buildServer}=await import('../../apps/api/src/server.js');app=await buildServer();await app.ready();
 const signup=async(label:string)=>{const email=`user-${randomUUID()}@example.com`;const response=await app.inject({method:'POST',url:'/api/auth/sign-up/email',headers:{'content-type':'application/json',origin:'http://localhost:3001'},payload:JSON.stringify({email,password:'Test-password-123',name:label,timezone:'Asia/Shanghai'})});expect(response.statusCode,response.body).toBe(200);return{email,token:String(response.headers['set-auth-token']),id:response.json().user.id as string};};
 const owner=await signup('拥有者');const friend=await signup('朋友');ownerToken=owner.token;friendToken=friend.token;ownerId=owner.id;friendEmail=friend.email;const {db}=await import('../../apps/api/src/db/index.js');await db.user.updateMany({where:{id:{in:[owner.id,friend.id]}},data:{emailVerified:true}});
},30000);
afterAll(async()=>{await app?.close();const {db}=await import('../../apps/api/src/db/index.js');await db.$disconnect();});
describe.sequential('真实 PostgreSQL / Better Auth 双账号闭环',()=>{
 it('就绪接口返回与包一致的共享服务版本',async()=>{
  const ready=await app.inject({method:'GET',url:'/api/ready'});
  expect(ready.statusCode).toBe(200);
  expect(ready.json()).toEqual({status:'ready',version:API_VERSION});
  expect(API_VERSION).not.toBe('0.0.0-unknown');
 });
 it('初始化无习惯文件夹，10 并发 ensure 只生成一份计划与实例',async()=>{const b=await request<BootstrapDTO>('GET','/bootstrap');expect(b.status).toBe(200);expect(b.data.nodes.filter(n=>n.kind==='folder').map(n=>n.title)).toEqual(['每日计划','文档','随笔']);const result=await Promise.all(Array.from({length:10},()=>request<{documentId:string}>('POST','/daily-plans/ensure',{date:'2099-11-28'})));expect(result.every(r=>r.status===200),JSON.stringify(result)).toBe(true);expect(new Set(result.map(r=>r.data.documentId)).size).toBe(1);docId=result[0].data.documentId;const doc=await request<DocumentDTO>('GET',`/documents/${docId}`);expect(doc.data.tasks).toHaveLength(3);groupId=doc.data.groups[0].id;});
 it('移除模板接口与配置；普通文档编辑不影响后续新建',async()=>{
  const b=(await request<BootstrapDTO>('GET','/bootstrap')).data;
  expect(b).not.toHaveProperty('templates');expect(b.settings).not.toHaveProperty('dailyTemplateId');
  expect(b.nodes.every(n=>!n.folder||!('defaultTemplateId' in n.folder)&&!('templateEnabled' in n.folder))).toBe(true);
  expect((await request('GET','/templates')).status).toBe(404);
  expect((await request('POST','/templates',{documentId:docId,name:'已移除'})).status).toBe(404);
  expect((await request('POST','/nodes',{kind:'document',templateId:randomUUID()})).status).toBe(400);
  expect((await request('PATCH',`/folders/${b.settings.dailyPlanFolderId}/settings`,{templateEnabled:true})).status).toBe(400);
  const first=(await request<{id:string}>('POST','/nodes',{kind:'document'})).data;
  const doc=(await request<DocumentDTO>('GET',`/documents/${first.id}`)).data;
  expect(doc).not.toHaveProperty('templateOriginId');
  expect((await request('PUT',`/documents/${first.id}/content`,{content:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'只属于这篇文档'}]}]},schemaVersion:1,expectedVersion:doc.version,clientMutationId:randomUUID()})).status).toBe(200);
  const second=(await request<{id:string}>('POST','/nodes',{kind:'document'})).data;
  expect((await request<DocumentDTO>('GET',`/documents/${second.id}`)).data.content).toEqual({type:'doc',content:[{type:'paragraph'}]});
  const exported=(await request<Record<string,unknown>>('GET','/export')).data;
  expect(exported).not.toHaveProperty('templates');
 });
 it('文档插入事务、同名事项不合并，任务 JSON 仅引用身份',async()=>{let doc=(await request<DocumentDTO>('GET',`/documents/${docId}`)).data;const create=()=>request<TaskDTO>('POST','/tasks',{id:randomUUID(),nodeId:randomUUID(),title:'学习',documentId:docId,groupId,expectedDocumentVersion:doc.version,recordDate:'2099-11-28'});const a=await create();expect(a.status,JSON.stringify(a.error)).toBe(200);taskId=a.data.id;doc=(await request<DocumentDTO>('GET',`/documents/${docId}`)).data;const b=await create();expect(b.data.id).not.toBe(taskId);expect(JSON.stringify(doc.content)).not.toContain('"completed"');expect(JSON.stringify(doc.content)).not.toContain('学习');});
 it('旧版本拒绝；用时按整体时长替换，不做分段总值覆盖',async()=>{const task=(await request<TaskDTO>('GET',`/tasks/${taskId}`)).data;expect((await request('PATCH',`/tasks/${taskId}`,{expectedVersion:task.version,completed:true})).status).toBe(200);expect((await request('PATCH',`/tasks/${taskId}`,{expectedVersion:task.version,title:'过期'})).status).toBe(409);await request('POST',`/tasks/${taskId}/time-entries`,{durationSeconds:1500,note:'上午'});const result=await request<TaskDTO>('POST',`/tasks/${taskId}/time-entries`,{durationSeconds:1200,note:'下午'});expect(result.data.actualSeconds).toBe(2700);const replaced=await request<TaskDTO>('PUT',`/tasks/${taskId}/manual-duration`,{value:'60'});expect(replaced.status,JSON.stringify(replaced.error)).toBe(200);expect(replaced.data.actualSeconds).toBe(3600);expect(replaced.data.timeEntryCount).toBe(1);});
 it('计划成员自动加入并去重，连接开关接口已移除',async()=>{
  expect((await request('PATCH',`/nodes/${docId}/connections`,{records:false})).status).toBe(404);expect((await request('PATCH',`/documents/${docId}/settings`,{groups:[{id:groupId,recordsEnabled:false}]})).status).toBe(400);expect((await request('PATCH',`/documents/${docId}/settings`,{recordsDefault:false})).status).toBe(400);
  const task=(await request<TaskDTO>('GET',`/tasks/${taskId}`)).data;await request('PATCH',`/tasks/${taskId}`,{expectedVersion:task.version,directRecords:true});expect((await request<TaskDTO[]>('GET','/records')).data.filter(t=>t.id===taskId)).toHaveLength(1);expect((await request<DocumentDTO>('GET',`/documents/${docId}`)).data.tasks.some(t=>t.id===taskId)).toBe(true);
 });
 it('共享 DTO 不含正文/资料 ID；朋友不能写，评论幂等与回复 ACL',async()=>{const share=await request<{id:string}>('POST','/shares',{email:friendEmail});expect(share.status).toBe(200);shareId=share.data.id;const shared=await request<TaskDTO[]>('GET',`/shared/${ownerId}/records`,undefined,friendToken);expect(shared.status).toBe(200);expect(shared.data.find(t=>t.id===taskId)).toBeDefined();expect(JSON.stringify(shared.data)).not.toContain('linkedDocumentId');expect((await request('PATCH',`/tasks/${taskId}`,{expectedVersion:1,title:'越权'},friendToken)).status).toBe(404);expect((await request('GET',`/documents/${docId}`,undefined,friendToken)).status).toBe(404);const mutation=randomUUID();const comments=await Promise.all([1,2].map(()=>request<{id:string}>('POST',`/record-tasks/${taskId}/comments`,{body:'<script>仅纯文本</script>',clientMutationId:mutation},friendToken)));expect(comments.every(c=>c.status===200)).toBe(true);expect(comments[0].data.id).toBe(comments[1].data.id);const reply=await request('POST',`/record-tasks/${taskId}/comments`,{body:'回复',rootId:comments[0].data.id,replyToId:comments[0].data.id,clientMutationId:randomUUID()});expect(reply.status).toBe(200);expect((await request('PATCH',`/comments/${comments[0].data.id}`,{body:'不能改他人'},ownerToken)).status).toBe(403);});
 it('取消共享后立即拒绝旧记录与评论请求',async()=>{await request('DELETE',`/shares/${shareId}`);expect((await request('GET',`/shared/${ownerId}/records`,undefined,friendToken)).status).toBe(403);expect((await request('GET',`/record-tasks/${taskId}/comments`,undefined,friendToken)).status).toBe(403);});
 it('suppression 不补回；复制生成全新任务，无完成/实际用时',async()=>{const doc=(await request<DocumentDTO>('GET',`/documents/${docId}`)).data;const habit=doc.tasks.find(t=>t.habitId)!;await request('DELETE',`/tasks/${habit.id}`);await request('POST','/daily-plans/ensure',{date:'2099-11-28'});const after=(await request<DocumentDTO>('GET',`/documents/${docId}`)).data;expect(after.tasks.some(t=>t.id===habit.id)).toBe(false);const copy=await request<{id:string}>('POST',`/documents/${docId}/duplicate`,{});expect(copy.status).toBe(200);const copied=(await request<DocumentDTO>('GET',`/documents/${copy.data.id}`)).data;expect(copied.tasks.every(t=>!doc.tasks.some(o=>o.id===t.id))).toBe(true);expect(copied.tasks.every(t=>!t.completed&&t.actualSeconds===0)).toBe(true);});
 it('导入并发成功回执幂等；不创建 Task',async()=>{const bootstrap=(await request<BootstrapDTO>('GET','/bootstrap')).data;const input={clientImportId:randomUUID(),targetFolderId:bootstrap.settings.dailyPlanFolderId,title:'导入样本',content:{type:'doc',content:[{type:'taskList',content:[{type:'taskItem',attrs:{checked:true},content:[{type:'paragraph',content:[{type:'text',text:'普通勾选'}]}]}]}]},schemaVersion:1,sourceName:'导入样本.md',sourceFormat:'md',converterVersion:'1.0.0',warnings:[]};const saved=await Promise.all([1,2,3].map(()=>request<{documentId:string}>('POST','/imports/documents',input)));expect(saved.every(s=>s.status===200),JSON.stringify(saved)).toBe(true);expect(new Set(saved.map(s=>s.data.documentId)).size).toBe(1);const doc=(await request<DocumentDTO>('GET',`/documents/${saved[0].data.documentId}`)).data;expect(doc.tasks).toHaveLength(0);expect(doc.calendarDefault||doc.recordsDefault||doc.includeHabits).toBe(false);});
 it('普通文档拒绝转换；每日计划主动转换和反向转换保留文字状态，保存幂等',async()=>{
  const node=(await request<{id:string}>('POST','/nodes',{kind:'document',title:'转换测试'})).data;
  const content={type:'doc',content:[{type:'taskList',content:[{type:'taskItem',attrs:{checked:true},content:[{type:'paragraph',content:[{type:'text',text:'普通已完成'}]}]},{type:'taskItem',attrs:{checked:false},content:[{type:'paragraph',content:[{type:'text',text:'普通待办'}]}]}]}]};
  let doc=(await request<DocumentDTO>('GET',`/documents/${node.id}`)).data;const mutation=randomUUID();const payload={content,schemaVersion:1,expectedVersion:doc.version,clientMutationId:mutation};
  const saved=await request<DocumentDTO>('PUT',`/documents/${node.id}/content`,payload);expect((await request<DocumentDTO>('PUT',`/documents/${node.id}/content`,payload)).data.version).toBe(saved.data.version);
  expect((await request('POST',`/documents/${node.id}/convert-group`,{index:0,expectedVersion:saved.data.version,mode:'record'})).error.code).toBe('NOT_DAILY_PLAN');
  const id=(await request<{documentId:string}>('POST','/daily-plans/ensure',{date:'2094-03-01'})).data.documentId;doc=(await request<DocumentDTO>('GET',`/documents/${id}`)).data;
  await request('PUT',`/documents/${id}/content`,{content,schemaVersion:1,expectedVersion:doc.version,clientMutationId:randomUUID()});doc=(await request<DocumentDTO>('GET',`/documents/${id}`)).data;
  expect((await request('POST',`/documents/${id}/convert-group`,{index:0,expectedVersion:doc.version,mode:'record'})).status).toBe(200);doc=(await request<DocumentDTO>('GET',`/documents/${id}`)).data;expect(doc.tasks).toHaveLength(2);expect(doc.tasks.some(t=>t.completed)).toBe(true);
  await request('POST',`/documents/${id}/convert-group`,{index:0,expectedVersion:doc.version,mode:'plain'});const plain=(await request<DocumentDTO>('GET',`/documents/${id}`)).data;expect(plain.tasks).toHaveLength(0);expect(JSON.stringify(plain.content)).toContain('普通已完成');expect((await request('GET',`/tasks/${doc.tasks[0].id}`)).status).toBe(200);
 });
 it('文件夹回收阻断来源，恢复还原；直接标记不受祖先误删',async()=>{const folder=(await request<{id:string}>('POST','/nodes',{kind:'folder',title:'回收测试'})).data;const node={id:(await request<{documentId:string}>('POST','/daily-plans/ensure',{date:'2094-03-02',folderId:folder.id})).data.documentId};const group=randomUUID();const content={type:'doc',content:[{type:'recordGroup',attrs:{nodeId:randomUUID(),groupId:group,presentation:'todo'}}]};await request('PUT',`/documents/${node.id}/content`,{content,schemaVersion:1,expectedVersion:(await request<DocumentDTO>('GET',`/documents/${node.id}`)).data.version,clientMutationId:randomUUID()});const doc=(await request<DocumentDTO>('GET',`/documents/${node.id}`)).data;const task=await request<TaskDTO>('POST','/tasks',{id:randomUUID(),title:'只来自文件夹',documentId:node.id,groupId:group,expectedDocumentVersion:doc.version});expect(task.status).toBe(200);await request('DELETE',`/nodes/${folder.id}`);let records=(await request<TaskDTO[]>('GET','/records')).data;expect(records.some(t=>t.id===task.data.id)).toBe(false);expect(records.some(t=>t.id===taskId)).toBe(true);await request('POST',`/nodes/${folder.id}/restore`,{});records=(await request<TaskDTO[]>('GET','/records')).data;expect(records.some(t=>t.id===task.data.id)).toBe(true);expect((await request('PATCH',`/nodes/${folder.id}`,{parentId:node.id})).error.code).toBe('NOT_FOLDER');});
 it('文档不保存日期，改名或切换目录不改变每日定位',async()=>{
  const original=(await request<DocumentDTO>('GET',`/documents/${docId}`)).data;
  expect(original).not.toHaveProperty('recordDate');expect(original.planDate).toBe('2099-11-28');
  await request('PATCH',`/nodes/${docId}`,{title:'任意名称'});
  const reopened=await request<{documentId:string}>('POST','/daily-plans/ensure',{date:'2099-11-28'});
  expect(reopened.data.documentId).toBe(docId);
  const folder=(await request<{id:string}>('POST','/nodes',{kind:'folder',title:'另一每日目录'})).data;
  const another=await request<{documentId:string}>('POST','/daily-plans/ensure',{date:'2099-11-28',folderId:folder.id});
  expect(another.status).toBe(200);expect(another.data.documentId).toBe(docId);
 });
 it('四种文件名前缀持久保存；只有每日计划默认日期；文档不能成为父节点',async()=>{
  const bootstrap=(await request<BootstrapDTO>('GET','/bootstrap')).data;
  expect(bootstrap.nodes.find(n=>n.id===bootstrap.settings.dailyPlanFolderId)?.folder?.prefixMode).toBe('date');
  const folder=(await request<{id:string}>('POST','/nodes',{kind:'folder',title:'命名测试'})).data;
  const create=()=>request<{id:string;title:string}>('POST','/nodes',{kind:'document',parentId:folder.id});
  const first=(await create()).data;expect(first.title).toBe('未命名');
  for(const [mode,expected] of [['date',/^\d{4}-\d{2}-\d{2}$/],['custom',/^项目$/],['date-custom',/^\d{4}-\d{2}-\d{2} · 项目$/],['none',/^未命名$/]]as const){
   expect((await request('PATCH',`/folders/${folder.id}/settings`,{prefixMode:mode,prefixText:'项目'})).status).toBe(200);
   expect((await create()).data.title).toMatch(expected);
   const saved=(await request<BootstrapDTO>('GET','/bootstrap')).data.nodes.find(n=>n.id===folder.id)?.folder;
   expect(saved?.prefixMode).toBe(mode);expect(saved?.prefixText).toBe('项目');
  }
  expect((await request<BootstrapDTO>('GET','/bootstrap')).data.nodes.find(n=>n.id===first.id)?.title).toBe('未命名');
  expect((await request('POST','/nodes',{kind:'document',parentId:first.id})).error.code).toBe('NOT_FOLDER');
 });
 it('空白新建、命名兜底、显式标题与同名身份彼此独立',async()=>{
  const folder=(await request<{id:string}>('POST','/nodes',{kind:'folder',title:'命名关联测试'})).data;
  await request('PATCH',`/folders/${folder.id}/settings`,{prefixMode:'date'});
  const create=()=>request<{id:string;title:string}>('POST','/nodes',{kind:'document',parentId:folder.id});
  const a=(await create()).data,other=(await create()).data;
  expect(a.title).toMatch(/^\d{4}-\d{2}-\d{2}$/);expect(other.title).toBe(a.title);expect(other.id).not.toBe(a.id);
  const document=(await request<DocumentDTO>('GET',`/documents/${a.id}`)).data;
  expect(document.content).toEqual({type:'doc',content:[{type:'paragraph'}]});expect(document.groups).toHaveLength(0);expect(document.tasks).toHaveLength(0);expect(document.planDate).toBeNull();
  const explicit=(await request<{id:string;title:string}>('POST','/nodes',{kind:'document',parentId:folder.id,title:'我命名的 · 未命名'})).data;
  expect(explicit.title).toBe('我命名的 · 未命名');
  await request('PATCH',`/folders/${folder.id}/settings`,{prefixMode:'custom',prefixText:'   '});
  expect((await create()).data.title).toBe('未命名');
  await request('PATCH',`/folders/${folder.id}/settings`,{prefixMode:'custom',prefixText:'  项目  '});
  expect((await create()).data.title).toBe('项目');
  await request('PATCH',`/folders/${folder.id}/settings`,{prefixMode:'date-custom',prefixText:'   '});
  expect((await create()).data.title).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  const nodes=(await request<BootstrapDTO>('GET','/bootstrap')).data.nodes;
  expect(nodes.find(n=>n.id===a.id)?.title).toBe(a.title);expect(nodes.find(n=>n.id===explicit.id)?.title).toBe(explicit.title);
  const imported=await request<{documentId:string}>('POST','/imports/documents',{clientImportId:randomUUID(),targetFolderId:folder.id,title:'导入原文件名',content:{type:'doc',content:[{type:'paragraph'}]},schemaVersion:1,sourceName:'导入原文件名.txt',sourceFormat:'txt',converterVersion:'1.0.0',warnings:[]});
  expect(imported.status).toBe(200);expect((await request<BootstrapDTO>('GET','/bootstrap')).data.nodes.find(n=>n.id===imported.data.documentId)?.title).toBe('导入原文件名');
 });
 it('Today 每日索引和默认前缀变更不影响已有计划',async()=>{
  const b=(await request<BootstrapDTO>('GET','/bootstrap')).data;const folder=b.settings.dailyPlanFolderId!;
  await request('PATCH',`/folders/${folder}/settings`,{prefixMode:'date',prefixText:''});
  const first=(await request<{documentId:string}>('POST','/daily-plans/ensure',{date:'2099-12-31'})).data;
  const initial=(await request<BootstrapDTO>('GET','/bootstrap')).data.nodes.find(n=>n.id===first.documentId)!;
  expect(initial.title).toBe('2099-12-31');
  expect((await request('PATCH',`/nodes/${first.documentId}`,{title:'我的今日计划'})).status).toBe(400);
  await request('PATCH',`/folders/${folder}/settings`,{prefixMode:'custom',prefixText:'计划'});
  expect((await request<{documentId:string}>('POST','/daily-plans/ensure',{date:'2099-12-31'})).data.documentId).toBe(first.documentId);
  expect((await request<BootstrapDTO>('GET','/bootstrap')).data.nodes.find(n=>n.id===first.documentId)?.title).toBe('2099-12-31');
  await request('PATCH',`/folders/${folder}/settings`,{prefixMode:'date',prefixText:''});
 });
 it('Today 固定每日入口：旧内容偏好无效，当天并发唯一，其他日期空态且不补历史',async()=>{
  const date=today('Asia/Shanghai');
  await request('PUT','/view-preferences/today-content',{mode:'none'});
  const opened=await Promise.all([1,2,3].map(()=>request<{documentId:string}>('POST','/today/resolve',{date})));
  expect(opened.every(r=>r.status===200)).toBe(true);expect(new Set(opened.map(r=>r.data.documentId)).size).toBe(1);expect(opened[0].data.documentId).toBeTruthy();
  const count=(await request<BootstrapDTO>('GET','/bootstrap')).data.nodes.length;
  expect((await request('POST','/today/resolve',{date:'2088-05-02'})).data).toMatchObject({documentId:null,reason:'missing'});
  expect((await request<BootstrapDTO>('GET','/bootstrap')).data.nodes.length).toBe(count);
  const created=await request<{documentId:string}>('POST','/today/resolve',{date:'2088-05-02',create:true});expect(created.status).toBe(200);
  expect((await request('POST','/today/resolve',{date:'2088-05-02'})).data).toMatchObject({documentId:created.data.documentId});
 });
 it('Today 删除后等待恢复或明确重建，永久删除后也不自动创建',async()=>{
  const date=today('Asia/Shanghai');const original=(await request<{documentId:string}>('POST','/today/resolve',{date})).data.documentId;
  await request('DELETE',`/nodes/${original}`);
  expect((await request('POST','/today/resolve',{date})).data).toMatchObject({documentId:null,reason:'deleted',restoreNodeIds:[original]});
  await request('POST',`/nodes/${original}/restore`,{});
  expect((await request('POST','/today/resolve',{date})).data).toMatchObject({documentId:original});
  await request('DELETE',`/nodes/${original}`);await request('POST',`/nodes/${original}/permanently-delete`,{confirm:true});
  expect((await request('POST','/today/resolve',{date})).data).toMatchObject({documentId:null,reason:'deleted',restoreNodeIds:[]});
  const made=await Promise.all([1,2,3].map(()=>request<{documentId:string}>('POST','/today/resolve',{date,create:true})));
  expect(made.every(r=>r.status===200)).toBe(true);expect(new Set(made.map(r=>r.data.documentId)).size).toBe(1);expect(made[0].data.documentId).not.toBe(original);
 });
 it('Today 使用设置中的目录，祖先恢复及移动后的索引保持有效',async()=>{
  const bootstrap=(await request<BootstrapDTO>('GET','/bootstrap')).data;
  const folder=(await request<{id:string}>('POST','/nodes',{kind:'folder',title:'新的每日目录'})).data.id;
  const other=(await request<{id:string}>('POST','/nodes',{kind:'folder',title:'移动目的地'})).data.id;
  await request('PATCH','/settings',{dailyPlanFolderId:folder});
  const date='2088-05-03',id=(await request<{documentId:string}>('POST','/today/resolve',{date,create:true})).data.documentId;
  const doc=(await request<DocumentDTO>('GET',`/documents/${id}`)).data;
  expect((await request<BootstrapDTO>('GET','/bootstrap')).data.nodes.find(n=>n.id===id)?.parentId).toBe(folder);expect(doc.includeHabits).toBe(true);
  await request('DELETE',`/nodes/${folder}`);
  expect((await request('POST','/today/resolve',{date})).data).toMatchObject({documentId:null,reason:'deleted',restoreNodeIds:[folder]});
  await request('POST',`/nodes/${folder}/restore`,{});await request('PATCH',`/nodes/${id}`,{parentId:other});
  await request('DELETE',`/nodes/${folder}`);await request('POST',`/nodes/${folder}/permanently-delete`,{confirm:true});
  expect((await request('POST','/today/resolve',{date})).data).toMatchObject({documentId:id});
  await request('PATCH','/settings',{dailyPlanFolderId:bootstrap.settings.dailyPlanFolderId});
 });
 it('普通正文待办始终是文档内容，不能通过旧连接接口变成事项',async()=>{
  const folder=(await request<{id:string}>('POST','/nodes',{kind:'folder',title:'正文隔离'})).data.id;
  expect((await request('PATCH',`/nodes/${folder}/connections`,{calendar:true,records:true})).status).toBe(404);
  const node=(await request<{id:string}>('POST','/nodes',{kind:'document',parentId:folder})).data;
  const doc=(await request<DocumentDTO>('GET',`/documents/${node.id}`)).data;
  const content={type:'doc',content:[{type:'taskList',content:[{type:'taskItem',attrs:{checked:true},content:[{type:'paragraph',content:[{type:'text',text:'仅正文',marks:[{type:'bold'}]}]}]}]}]};
  expect((await request('PUT',`/documents/${node.id}/content`,{content,schemaVersion:1,expectedVersion:doc.version,clientMutationId:randomUUID()})).status).toBe(200);
  for(const enabled of [false,true]){expect((await request('PATCH',`/nodes/${node.id}/connections`,{calendar:enabled,records:enabled})).status).toBe(404);const after=(await request<DocumentDTO>('GET',`/documents/${node.id}`)).data;expect(after.tasks).toHaveLength(0);expect(JSON.stringify(after.content)).toContain('bold');expect(JSON.stringify(after.content)).toContain('仅正文');}
 });
 it('导入文档保持纯内容，不再提供主动连接能力',async()=>{
  const folder=(await request<{id:string}>('POST','/nodes',{kind:'folder',title:'连接与导入隔离'})).data.id;
  expect((await request('PATCH',`/nodes/${folder}/connections`,{calendar:true,records:true})).status).toBe(404);
  const imported=await request<{documentId:string}>('POST','/imports/documents',{clientImportId:randomUUID(),targetFolderId:folder,title:'普通勾选导入',content:{type:'doc',content:[{type:'taskList',content:[{type:'taskItem',attrs:{checked:true},content:[{type:'paragraph',content:[{type:'text',text:'导入保留纯内容'}]}]}]}]},schemaVersion:1,sourceName:'普通.md',sourceFormat:'md',converterVersion:'1',warnings:[]});
  expect(imported.status,JSON.stringify(imported.error)).toBe(200);let doc=(await request<DocumentDTO>('GET',`/documents/${imported.data.documentId}`)).data;
  expect(doc.tasks).toHaveLength(0);expect(doc.calendarDefault||doc.recordsDefault).toBe(false);
  expect((await request('PATCH',`/nodes/${doc.nodeId}/connections`,{records:true})).status).toBe(404);doc=(await request<DocumentDTO>('GET',`/documents/${doc.nodeId}`)).data;expect(doc.tasks).toHaveLength(0);expect(JSON.stringify(doc.content)).toContain('导入保留纯内容');
 });
 it('分栏和嵌套普通待办保持结构与同名独立身份；副本重建身份并清空完成用时',async()=>{
  const folder=(await request<{id:string}>('POST','/nodes',{kind:'folder',title:'嵌套连接'})).data.id;expect((await request('PATCH',`/nodes/${folder}/connections`,{records:true})).status).toBe(404);
  const id=(await request<{id:string}>('POST','/nodes',{kind:'document',parentId:folder})).data.id;
  const initial=(await request<DocumentDTO>('GET',`/documents/${id}`)).data;
  const item=(checked:boolean):Record<string,unknown>=>({type:'taskItem',attrs:{checked},content:[{type:'paragraph',content:[{type:'text',text:'同名待办',marks:[{type:'bold'}]}]}]});
  const parent=item(true);(parent.content as unknown[]).push({type:'taskList',content:[item(false)]});
  const content={type:'doc',content:[{type:'columns',attrs:{nodeId:randomUUID()},content:[{type:'column',attrs:{nodeId:randomUUID(),width:6},content:[{type:'taskList',content:[parent]}]},{type:'column',attrs:{nodeId:randomUUID(),width:6},content:[{type:'paragraph',content:[{type:'text',text:'其他栏内容'}]}]}]}]};
  const saved=await request<DocumentDTO>('PUT',`/documents/${id}/content`,{content,schemaVersion:1,expectedVersion:initial.version,clientMutationId:randomUUID()});
  expect(saved.status,JSON.stringify(saved.error)).toBe(200);expect(saved.data.tasks).toHaveLength(0);expect(saved.data.groups).toHaveLength(0);expect(JSON.stringify(saved.data.content)).toContain('bold');expect(JSON.stringify(saved.data.content)).toContain('其他栏内容');
  const copied=(await request<{id:string}>('POST',`/documents/${id}/duplicate`,{})).data;
  for(const nodeId of [copied.id]){const doc=(await request<DocumentDTO>('GET',`/documents/${nodeId}`)).data;expect(doc.tasks).toHaveLength(0);expect(doc.tasks.every(t=>!saved.data.tasks.some(old=>old.id===t.id)&&!t.completed&&t.actualSeconds===0)).toBe(true);expect(JSON.stringify(doc.content)).toContain('bold');}
 });
 it('永久删除需确认及所有权；仅删除该来源，不删除直接连接仍使用的事项',async()=>{
  const folder=(await request<{id:string}>('POST','/nodes',{kind:'folder',title:'永久删除测试'})).data;
  const node={id:(await request<{documentId:string}>('POST','/daily-plans/ensure',{date:'2094-03-03',folderId:folder.id})).data.documentId};
  const group=randomUUID();
  await request('PUT',`/documents/${node.id}/content`,{content:{type:'doc',content:[{type:'recordGroup',attrs:{nodeId:randomUUID(),groupId:group}}]},schemaVersion:1,expectedVersion:(await request<DocumentDTO>('GET',`/documents/${node.id}`)).data.version,clientMutationId:randomUUID()});
  const document=(await request<DocumentDTO>('GET',`/documents/${node.id}`)).data;
  expect((await request('POST',`/documents/${node.id}/reference-task`,{taskId,groupId:group,expectedDocumentVersion:document.version})).status).toBe(200);
  await request('DELETE',`/nodes/${folder.id}`);
  expect((await request('POST',`/nodes/${folder.id}/permanently-delete`,{confirm:true},friendToken)).status).toBe(404);
  expect((await request('POST',`/nodes/${folder.id}/permanently-delete`,{})).status).toBe(400);
  expect((await request('POST',`/nodes/${folder.id}/permanently-delete`,{confirm:true})).status).toBe(200);
  expect((await request('GET',`/documents/${node.id}`)).status).toBe(404);
  expect((await request('GET',`/tasks/${taskId}`)).status).toBe(200);
 });

 it('每日计划删除当前习惯引用不抹掉事项或其他来源，补齐不反复添加，撤销恢复同一身份',async()=>{
  const id=(await request<{documentId:string}>('POST','/daily-plans/ensure',{date:'2088-06-01'})).data.documentId;
  const original=(await request<import('../../packages/contracts/index.js').DocumentDTO>('GET',`/documents/${id}`)).data;const task=original.tasks.find(t=>t.habitId)!;
  await request('POST',`/tasks/${task.id}/time-entries`,{durationSeconds:600});
  const content=structuredClone(original.content);const remove=(node:typeof content)=>{node.content=node.content?.filter(child=>child.type!=='taskReference'||child.attrs?.taskId!==task.id);node.content?.forEach(remove);};remove(content);
  await request('PUT',`/documents/${id}/content`,{content,schemaVersion:1,expectedVersion:original.version,clientMutationId:randomUUID()});
  await request('POST',`/documents/${id}/habits/ensure`,{});await request('POST','/daily-plans/ensure',{date:'2088-06-01'});
  const removed=(await request<import('../../packages/contracts/index.js').DocumentDTO>('GET',`/documents/${id}`)).data;expect(removed.tasks.some(t=>t.id===task.id)).toBe(false);
  expect((await request('GET',`/tasks/${task.id}`)).status).toBe(404);
  await request('PUT',`/documents/${id}/content`,{content:original.content,schemaVersion:1,expectedVersion:removed.version,clientMutationId:randomUUID()});
  const restored=(await request<import('../../packages/contracts/index.js').DocumentDTO>('GET',`/documents/${id}`)).data;expect(restored.tasks.find(t=>t.id===task.id)?.actualSeconds).toBe(600);
 });

 it('限流返回真实429，不被包装成500，默认限制保留',async()=>{
  const {buildServer}=await import('../../apps/api/src/server.js');const limited=await buildServer({rateLimitMax:2});await limited.ready();
  try{expect((await limited.inject({method:'GET',url:'/api/health'})).statusCode).toBe(200);expect((await limited.inject({method:'GET',url:'/api/health'})).statusCode).toBe(200);const response=await limited.inject({method:'GET',url:'/api/health'});expect(response.statusCode).toBe(429);expect(response.json().error.code).toBe('RATE_LIMITED');}finally{await limited.close();}
 });

 it('目录时间元数据来自每日索引和创建时间，改名修改不改变计划归组日期',async()=>{
  const date='2025-03-20';const id=(await request<{documentId:string}>('POST','/daily-plans/ensure',{date})).data.documentId;
  const before=(await request<BootstrapDTO>('GET','/bootstrap')).data.nodes.find(node=>node.id===id)!;expect(before.planDate).toBe(date);expect(before.createdAt).toBeTruthy();
  await request('PATCH',`/nodes/${id}`,{title:'2099-01-01 改名不改日期'});const after=(await request<BootstrapDTO>('GET','/bootstrap')).data.nodes.find(node=>node.id===id)!;
  expect(after.planDate).toBe(date);expect(after.createdAt).toBe(before.createdAt);expect(after.parentId).toBe(before.parentId);expect(after.connections).toEqual(before.connections);
 });

 it('同一账号可绑定多个本地空间：切换当前共享保留各自快照，解除后不再可发布',async()=>{
  const first=randomUUID(),second=randomUUID(),device=randomUUID();
  const bind=(workspaceId:string)=>request<{generation:string}>('POST','/publisher/bind',{workspaceId,deviceId:device,takeover:true});
  const state=()=>request<{activeWorkspaceId:string;publisher:{workspaceId:string;revision:number}|null;spaces:{workspaceId:string;revision:number;active:boolean}[]}>('GET','/publisher');
  const publish=(generation:string,workspaceId:string,revision:number)=>request('PUT','/publisher/snapshot',{generation,deviceId:device,snapshot:{workspaceId,revision,tasks:[],fields:[]}});
  const boundFirst=await bind(first);expect(boundFirst.status).toBe(200);
  expect((await publish(boundFirst.data.generation,first,2)).status).toBe(200);
  const boundSecond=await bind(second);expect(boundSecond.status).toBe(200);
  let current=await state();expect(current.data.activeWorkspaceId).toBe(second);expect(current.data.spaces).toHaveLength(2);expect(current.data.spaces.find(space=>space.workspaceId===first)?.revision).toBe(2);
  // 非当前共享的空间不允许覆盖快照，避免接收者看到的内容在无人察觉时被替换。
  expect((await publish(boundFirst.data.generation,first,3)).error?.code).toBe('SPACE_INACTIVE');
  expect((await request('POST',`/publisher/spaces/${first}/activate`)).status).toBe(200);
  current=await state();expect(current.data.activeWorkspaceId).toBe(first);
  expect((await publish(boundFirst.data.generation,first,3)).status).toBe(200);
  expect((await request('DELETE',`/publisher/spaces/${second}`)).status).toBe(200);
  current=await state();expect(current.data.spaces.map(space=>space.workspaceId)).toEqual([first]);
  expect((await request('DELETE',`/publisher/spaces/${first}`)).status).toBe(200);
  current=await state();expect(current.data.publisher).toBeNull();expect(current.data.spaces).toEqual([]);
 });

});

it('数据面板接口拒绝已删除的 connected 统计范围',async()=>{
 expect((await request('GET','/analytics?scope=connected&start=2099-01-01&end=2099-12-31')).status).toBe(400);expect((await request('GET','/analytics?start=2099-01-01&end=2099-12-31')).status).toBe(200);
});
