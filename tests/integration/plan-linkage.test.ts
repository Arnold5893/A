import { beforeAll, afterAll, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import type { EditorNode } from '../../packages/contracts/index.js';
let ownerId: string;
beforeAll(async () => {
  const url = process.env.TEST_DATABASE_URL ?? 'postgresql://daylight:daylight_local@localhost:5432/daylight_test';
  if (!new URL(url).pathname.endsWith('_test')) throw Error('Only test databases are allowed');
  process.env.DATABASE_URL = url;
  const { db } = await import('../../apps/api/src/db/index.js');
  ownerId = randomUUID();
  await db.user.create({ data: { id: ownerId, name: '计划联动', email: `${ownerId}@example.com` } });
  const { initialize } = await import('../../apps/api/src/services/daily.js');
  await initialize(ownerId);
});
afterAll(async () => { const { db } = await import('../../apps/api/src/db/index.js'); await db.$disconnect(); });
const services = async () => ({ ...await import('../../apps/api/src/services/documents.js'), ...await import('../../apps/api/src/services/daily.js'), ...await import('../../apps/api/src/services/tasks.js') });
it('正文 Markdown 待办不生成事项，空标题创建被拒绝', async () => {
  const s = await services(); const node = await s.createNode(ownerId, { kind: 'document' });
  const doc = await s.getDocument(ownerId, node.id);
  const content: EditorNode = { type: 'doc', content: [{ type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: true }, content: [{ type: 'paragraph', content: [{ type: 'text', text: '只是正文' }] }] }] }] };
  const saved = await s.saveDocument(ownerId, node.id, content, doc.version);
  expect(saved.tasks).toHaveLength(0);
  await expect(s.createTask(ownerId, { title: '   ' })).rejects.toThrow();
});
it('改期保留 ID/用时/状态，原计划移除，目标最小创建且无习惯，重复改同日不改变排序', async () => {
  const s = await services(); const { documentId } = await s.ensureDaily(ownerId, '2097-12-31');
  const doc = await s.getDocument(ownerId, documentId);
  let task = await s.createTask(ownerId, { title: '健身', documentId, groupId: doc.groups[0].id, expectedDocumentVersion: doc.version });
  expect(task.recordDate).toBe('2097-12-31');
  task = await s.updateTask(ownerId, task.id, { expectedVersion: task.version, completed: true, progressPercent: 65 });
  task = await s.manualDuration(ownerId, task.id, '30');
  task = await s.updateTask(ownerId, task.id, { expectedVersion: task.version, recordDate: '2098-01-02' });
  const { db } = await import('../../apps/api/src/db/index.js');
  const target = await db.dailyPlanIndex.findUniqueOrThrow({ where: { ownerId_recordDate: { ownerId, recordDate: '2098-01-02' } } });
  expect((await s.getDocument(ownerId, documentId)).tasks.some(t => t.id === task.id)).toBe(false);
  const after = await s.getDocument(ownerId, target.documentId);
  expect(after.tasks.map(t => t.id)).toEqual([task.id]); expect(task.actualSeconds).toBe(1800); expect(task.completed).toBe(true);
  await s.updateTask(ownerId, task.id, { expectedVersion: task.version, recordDate: task.recordDate });
  expect((await s.getDocument(ownerId, target.documentId)).content).toEqual(after.content);
});
it('习惯改期不补回原执行，当天编辑不改定义，临时空标题保留已存标题', async () => {
  const s = await services(); const { documentId } = await s.ensureDaily(ownerId, '2098-02-01');
  const doc = await s.getDocument(ownerId, documentId); const task = doc.tasks.find(t => t.habitId)!;
  let changed = await s.updateTask(ownerId, task.id, { expectedVersion: task.version, title: '本次特别安排', recordDate: '2098-02-02' });
  await s.ensureHabitsIn((await import('../../apps/api/src/db/index.js')).db, ownerId, documentId);
  expect((await s.getDocument(ownerId, documentId)).tasks.some(t => t.id === task.id)).toBe(false);
  changed = await s.updateTask(ownerId, task.id, { expectedVersion: changed.version, title: '' });
  expect(changed.title).toBe('本次特别安排');
  const { db } = await import('../../apps/api/src/db/index.js');
  expect((await db.habitDefinition.findUniqueOrThrow({ where: { id: task.habitId! } })).title).toBe(task.title);
});
async function newTask(date:string,title='联动事项'){
 const s=await services();const {documentId}=await s.ensureDaily(ownerId,date);const doc=await s.getDocument(ownerId,documentId);
 return {s,documentId,task:await s.createTask(ownerId,{title,documentId,groupId:doc.groups[0].id,expectedDocumentVersion:doc.version})};
}
it('清除日期需确认，保留连接，可重设日期；撤销恢复原位置和时间',async()=>{
 const {s,task,documentId}=await newTask('2098-03-01');
 await expect(s.updateTask(ownerId,task.id,{expectedVersion:task.version,recordDate:null})).rejects.toThrow('确认');
 const cleared=await s.updateTask(ownerId,task.id,{expectedVersion:task.version,recordDate:null,confirmClearDate:true});
 expect(cleared.dailyDocumentId).toBeNull();expect(cleared.recordDate).toBeNull();
 const {queryTasks}=await import('../../apps/api/src/services/scope.js');
 expect((await queryTasks(ownerId,'records',{})).data.some(t=>t.id===task.id)).toBe(true);
 const {undoTaskMutation}=await import('../../apps/api/src/services/tasks.js');
 const restored=await undoTaskMutation(ownerId,cleared.undoToken!);expect(restored.dailyDocumentId).toBe(documentId);
 const next=await s.updateTask(ownerId,task.id,{expectedVersion:restored.version,recordDate:'2098-03-02'});
 expect(next.dailyDocumentId).not.toBe(documentId);
});
it('同日时间修改不改变文档或排序，跨日保留结束日期，跨年时间随改期平移',async()=>{
 const {s,task,documentId}=await newTask('2098-12-31');const before=await s.getDocument(ownerId,documentId);
 let changed=await s.updateTask(ownerId,task.id,{expectedVersion:task.version,scheduledStart:'2098-12-31T15:00:00Z',scheduledEnd:'2099-01-01T02:00:00Z'});
 expect((await s.getDocument(ownerId,documentId)).content).toEqual(before.content);
 changed=await s.updateTask(ownerId,task.id,{expectedVersion:changed.version,recordDate:'2099-01-02'});
 expect(changed.scheduledStart).toBe('2099-01-02T15:00:00.000Z');expect(changed.scheduledEnd).toBe('2099-01-03T02:00:00.000Z');
});
it('改期事务失败完整回滚，重试与并发不重复创建',async()=>{
 const {s,task,documentId}=await newTask('2098-04-01');
 await expect(s.updateTask(ownerId,task.id,{expectedVersion:task.version,recordDate:'2098-04-02',scheduledStart:'2098-04-02T02:00:00Z',scheduledEnd:'2098-04-02T01:00:00Z'})).rejects.toThrow();
 expect((await s.getDocument(ownerId,documentId)).tasks.some(t=>t.id===task.id)).toBe(true);
 const {db}=await import('../../apps/api/src/db/index.js');expect(await db.dailyPlanIndex.count({where:{ownerId,recordDate:'2098-04-02'}})).toBe(0);
 const clientMutationId=randomUUID();const results=await Promise.all([1,2,3].map(()=>s.updateTask(ownerId,task.id,{expectedVersion:task.version,recordDate:'2098-04-02',clientMutationId})));
 expect(new Set(results.map(t=>t.id)).size).toBe(1);expect(await db.dailyPlanIndex.count({where:{ownerId,recordDate:'2098-04-02'}})).toBe(1);expect(await db.documentTask.count({where:{taskId:task.id}})).toBe(1);
});
it('目标已有习惯执行时保留两次身份与原定日期，不重复统计',async()=>{
 const s=await services();const a=await s.ensureDaily(ownerId,'2098-05-01'),b=await s.ensureDaily(ownerId,'2098-05-02');
 const task=(await s.getDocument(ownerId,a.documentId)).tasks.find(t=>t.habitId)!;
 const other=(await s.getDocument(ownerId,b.documentId)).tasks.find(t=>t.habitId===task.habitId)!;
 await s.updateTask(ownerId,task.id,{expectedVersion:task.version,recordDate:'2098-05-02'});
 const after=await s.getDocument(ownerId,b.documentId);const pair=after.tasks.filter(t=>t.habitId===task.habitId);
 expect(pair.map(t=>t.id).sort()).toEqual([task.id,other.id].sort());expect(pair.map(t=>t.originalDate).sort()).toEqual(['2098-05-01','2098-05-02']);
});
it('习惯删除、重开与恢复，只影响本次执行',async()=>{
 const s=await services();const a=await s.ensureDaily(ownerId,'2098-06-01');const original=await s.getDocument(ownerId,a.documentId);const task=original.tasks.find(t=>t.habitId)!;
 await s.deleteTask(ownerId,task.id);await s.ensureDaily(ownerId,'2098-06-01');expect((await s.getDocument(ownerId,a.documentId)).tasks.some(t=>t.id===task.id)).toBe(false);
 const {restoreTask}=await import('../../apps/api/src/services/tasks.js');await restoreTask(ownerId,task.id);
 expect((await s.getDocument(ownerId,a.documentId)).tasks.some(t=>t.id===task.id)).toBe(true);
});
it('旧关闭状态不再屏蔽计划事项，改期后自动同步',async()=>{
 const {s,task,documentId}=await newTask('2098-07-01');const doc=await s.getDocument(ownerId,documentId);
 const {db}=await import('../../apps/api/src/db/index.js');await db.recordGroup.update({where:{id:doc.groups[0].id},data:{calendarEnabled:false,recordsEnabled:false}});await db.task.update({where:{id:task.id},data:{calendarOverride:false,recordsOverride:false}});
 const moved=await s.updateTask(ownerId,task.id,{expectedVersion:task.version,recordDate:'2098-07-02'});
 expect(moved.calendarOverride).toBeNull();expect(moved.recordsOverride).toBeNull();
 const {queryTasks}=await import('../../apps/api/src/services/scope.js');
 expect((await queryTasks(ownerId,'records',{q:task.title})).data.some(t=>t.id===task.id)).toBe(true);
 expect((await s.getDocument(ownerId,moved.dailyDocumentId!)).tasks.some(t=>t.id===task.id)).toBe(true);
});
it('跨框移动保留身份和附属属性，撤销恢复原框及顺序',async()=>{
 const {s,task,documentId}=await newTask('2098-08-01');let doc=await s.getDocument(ownerId,documentId);const groupId=randomUUID();
 const content=structuredClone(doc.content) as unknown as EditorNode;content.content!.push({type:'recordGroup',attrs:{nodeId:randomUUID(),groupId},content:[]});await s.saveDocument(ownerId,documentId,content,doc.version);
 const moved=await s.updateTask(ownerId,task.id,{expectedVersion:task.version,targetDocumentId:documentId,targetGroupId:groupId,targetPosition:0});
 const {db}=await import('../../apps/api/src/db/index.js');expect((await db.documentTask.findFirstOrThrow({where:{taskId:task.id}})).groupId).toBe(groupId);
 const {undoTaskMutation}=await import('../../apps/api/src/services/tasks.js');await undoTaskMutation(ownerId,moved.undoToken!);doc=await s.getDocument(ownerId,documentId);
 expect(doc.tasks.some(t=>t.id===task.id)).toBe(true);expect((await db.documentTask.findFirstOrThrow({where:{taskId:task.id}})).groupId).not.toBe(groupId);
});
it('修改计划所属日期只移动本计划事项，日期冲突回滚',async()=>{
 const {s,task,documentId}=await newTask('2098-09-01');await s.moveNode(ownerId,documentId,{planDate:'2098-09-02'});
 const {db}=await import('../../apps/api/src/db/index.js');expect((await db.task.findUniqueOrThrow({where:{id:task.id}})).recordDate).toBe('2098-09-02');
 await s.ensureDaily(ownerId,'2098-09-03');await expect(s.moveNode(ownerId,documentId,{planDate:'2098-09-03'})).rejects.toThrow('已有');expect((await s.getDocument(ownerId,documentId)).planDate).toBe('2098-09-02');
});
it('默认目标框优先，既有事项顺序保持，撤销不覆盖后续编辑',async()=>{
 const {s,task}=await newTask('2098-10-01');const b=await s.ensureDaily(ownerId,'2098-10-02');const doc=await s.getDocument(ownerId,b.documentId);const groupId=randomUUID();const content=structuredClone(doc.content) as unknown as EditorNode;content.content!.push({type:'recordGroup',attrs:{nodeId:randomUUID(),groupId}});
 await s.saveDocument(ownerId,b.documentId,content,doc.version);await s.documentSettings(ownerId,b.documentId,{defaultGroupId:groupId});
 const changed=await s.updateTask(ownerId,task.id,{expectedVersion:task.version,recordDate:'2098-10-02'});
 const {db}=await import('../../apps/api/src/db/index.js');expect((await db.documentTask.findFirstOrThrow({where:{taskId:task.id}})).groupId).toBe(groupId);
 await s.updateTask(ownerId,task.id,{expectedVersion:changed.version,reflection:'后续编辑'});const {undoTaskMutation}=await import('../../apps/api/src/services/tasks.js');await expect(undoTaskMutation(ownerId,changed.undoToken!)).rejects.toThrow('后续编辑');
});
it('旧普通计划框转换保留正文、ID、用时及评论；无日期和损坏引用报告，重跑不重复',async()=>{
 const {db,transact}=await import('../../apps/api/src/db/index.js');const {repairPlanCompatibility}=await import('../../apps/api/src/services/plan-compatibility.js');const s=await services();
 const legacyOwner=randomUUID();await db.user.create({data:{id:legacyOwner,name:'旧数据',email:`${legacyOwner}@example.com`}});await s.initialize(legacyOwner);
 const node=await s.createNode(legacyOwner,{kind:'document',title:'2020-01-01 Daily Plan（并非每日计划）'});
 const task=await db.task.create({data:{ownerId:legacyOwner,title:'保留历史事项',recordDate:'2095-01-01',completed:true}});
 const undated=await db.task.create({data:{ownerId:legacyOwner,title:'',directRecords:true}});await db.timeEntry.create({data:{taskId:undated.id,ownerId:legacyOwner,durationSeconds:600}});
 const groupId=randomUUID();const content:EditorNode={type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'正文保留'}]},{type:'recordGroup',attrs:{nodeId:randomUUID(),groupId},content:[{type:'taskReference',attrs:{nodeId:randomUUID(),taskId:task.id}},{type:'taskReference',attrs:{nodeId:randomUUID(),taskId:undated.id}}]}]};
 await transact(legacyOwner,tx=>s.syncReferences(tx,legacyOwner,node.id,content));await db.recordGroup.update({where:{id:groupId},data:{calendarEnabled:true,recordsEnabled:true}});
 const report=await repairPlanCompatibility(legacyOwner) as {warnings:unknown[]};expect(report.warnings.length).toBeGreaterThan(0);
 const first=(await db.dailyPlanIndex.findMany({where:{ownerId:legacyOwner}})).map(i=>i.documentId);
 await repairPlanCompatibility(legacyOwner);expect((await db.dailyPlanIndex.findMany({where:{ownerId:legacyOwner}})).map(i=>i.documentId)).toEqual(first);
 const ordinary=await s.getDocument(legacyOwner,node.id);expect(JSON.stringify(ordinary.content)).toContain('正文保留');expect(JSON.stringify(ordinary.content)).toContain('保留历史事项');expect(JSON.stringify(ordinary.content)).not.toContain('recordGroup');expect(ordinary.planDate).toBeNull();
 expect((await db.task.findUniqueOrThrow({where:{id:task.id}})).completed).toBe(true);expect(await db.task.count({where:{ownerId:legacyOwner}})).toBe(2);expect(await db.timeEntry.count({where:{taskId:undated.id}})).toBe(1);
});
it('计划框正文待办不参与，选区批量转换失败全部回滚，重试保留新身份',async()=>{
 const {s,documentId}=await newTask('2093-01-01');const original=await s.getDocument(ownerId,documentId);
 const content=structuredClone(original.content) as unknown as EditorNode;content.content!.push({type:'taskList',content:[{type:'taskItem',content:[{type:'paragraph',content:[{type:'text',text:'框外待办'}]}]}]});
 const a=randomUUID(),b=randomUUID();content.content!.push({type:'recordGroup',attrs:{groupId:randomUUID(),nodeId:randomUUID()},content:[{type:'taskReference',attrs:{nodeId:randomUUID(),taskId:a,draftTitle:'选区第一段'}},{type:'taskReference',attrs:{nodeId:randomUUID(),taskId:b,draftTitle:' '}}]});
 await expect(s.saveDocument(ownerId,documentId,content,original.version)).rejects.toThrow('标题');
 const {db}=await import('../../apps/api/src/db/index.js');expect(await db.task.count({where:{id:{in:[a,b]}}})).toBe(0);expect((await s.getDocument(ownerId,documentId)).version).toBe(original.version);
 content.content!.at(-1)!.content![1].attrs!.draftTitle='选区第二段';const mutation=randomUUID();const saved=await s.saveDocument(ownerId,documentId,content,original.version,mutation);
 expect(saved.tasks.map(t=>t.id)).toEqual(expect.arrayContaining([a,b]));expect(saved.tasks.some(t=>t.title==='框外待办')).toBe(false);
 await s.saveDocument(ownerId,documentId,content,original.version,mutation);expect(await db.task.count({where:{id:{in:[a,b]}}})).toBe(2);
});
it('删除习惯后继续编辑正文不会意外恢复，撤销删除可恢复',async()=>{
 const s=await services();const {documentId}=await s.ensureDaily(ownerId,'2093-02-01');let doc=await s.getDocument(ownerId,documentId);const task=doc.tasks.find(t=>t.habitId)!;
 await s.deleteTask(ownerId,task.id);doc=await s.getDocument(ownerId,documentId);const content=structuredClone(doc.content) as unknown as EditorNode;content.content!.push({type:'paragraph',content:[{type:'text',text:'删除后继续写作'}]});await s.saveDocument(ownerId,documentId,content,doc.version);
 expect((await s.getDocument(ownerId,documentId)).tasks.some(t=>t.id===task.id)).toBe(false);
 const {restoreTask}=await import('../../apps/api/src/services/tasks.js');expect((await restoreTask(ownerId,task.id)).id).toBe(task.id);
});
it('习惯频率与停止规则只影响生成，不覆盖已有当天编辑',async()=>{
 const {db}=await import('../../apps/api/src/db/index.js');const s=await services();
 const habit=await db.habitDefinition.create({data:{ownerId,title:'周一习惯',activeFrom:'2090-01-01',activeUntil:'2090-01-31',daysOfWeek:[1]}});
 for(const date of ['2090-01-03','2090-02-06']){const {documentId}=await s.ensureDaily(ownerId,date);expect((await s.getDocument(ownerId,documentId)).tasks.some(t=>t.habitId===habit.id)).toBe(false);}
 const monday='2090-01-09';expect(new Date(`${monday}T12:00Z`).getUTCDay()).toBe(1);const {documentId}=await s.ensureDaily(ownerId,monday);const execution=(await s.getDocument(ownerId,documentId)).tasks.find(t=>t.habitId===habit.id)!;expect(execution).toBeDefined();
 await s.updateTask(ownerId,execution.id,{expectedVersion:execution.version,title:'本周单独调整'});await db.habitDefinition.update({where:{id:habit.id},data:{title:'整项改名'}});await s.ensureDaily(ownerId,monday);expect((await s.getDocument(ownerId,documentId)).tasks.find(t=>t.id===execution.id)?.title).toBe('本周单独调整');
});
it('撤销只清理本次创建且未编辑的空目标文档，有其他正文时保留',async()=>{
 const {s,task}=await newTask('2093-03-01');const {db}=await import('../../apps/api/src/db/index.js');const {undoTaskMutation}=await import('../../apps/api/src/services/tasks.js');
 let changed=await s.updateTask(ownerId,task.id,{expectedVersion:task.version,recordDate:'2093-03-02'});const emptyTarget=changed.dailyDocumentId!;let restored=await undoTaskMutation(ownerId,changed.undoToken!);expect(await db.node.findUnique({where:{id:emptyTarget}})).toBeNull();
 changed=await s.updateTask(ownerId,task.id,{expectedVersion:restored.version,recordDate:'2093-03-03'});const target=changed.dailyDocumentId!;const doc=await s.getDocument(ownerId,target);const content=structuredClone(doc.content) as unknown as EditorNode;content.content!.push({type:'paragraph',content:[{type:'text',text:'另一处编辑'}]});await s.saveDocument(ownerId,target,content,doc.version);
 restored=await undoTaskMutation(ownerId,changed.undoToken!);expect(restored.recordDate).toBe('2093-03-01');expect(JSON.stringify((await s.getDocument(ownerId,target)).content)).toContain('另一处编辑');
});
it('多个计划引用自动参与，最后一个有效计划回收才隐藏事项',async()=>{
 const {s,task,documentId}=await newTask('2093-04-01');const changed=await s.updateTask(ownerId,task.id,{expectedVersion:task.version,recordDate:'2093-04-02'});expect(changed.recordsOverride).toBeNull();
 const other=(await s.ensureDaily(ownerId,'2093-04-03')).documentId;const doc=await s.getDocument(ownerId,other);await s.referenceTask(ownerId,other,{taskId:task.id,groupId:doc.groups[0].id,expectedDocumentVersion:doc.version});
 const {queryTasks}=await import('../../apps/api/src/services/scope.js');await s.trashNode(ownerId,changed.dailyDocumentId!);expect((await queryTasks(ownerId,'records',{q:task.title})).data.some(t=>t.id===task.id)).toBe(true);await s.trashNode(ownerId,other);expect((await queryTasks(ownerId,'records',{q:task.title})).data.some(t=>t.id===task.id)).toBe(false);expect((await s.getDocument(ownerId,documentId)).tasks.some(t=>t.id===task.id)).toBe(false);
});
it('兼容迁移失败时正文与关联一并回滚，修复配置后可重跑',async()=>{
 const {db,transact}=await import('../../apps/api/src/db/index.js');const s=await services();const {repairPlanCompatibility}=await import('../../apps/api/src/services/plan-compatibility.js');
 const legacyOwner=randomUUID();await db.user.create({data:{id:legacyOwner,name:'迁移恢复',email:`${legacyOwner}@example.com`}});const settings=await s.initialize(legacyOwner);const doc=await s.createNode(legacyOwner,{kind:'document'});const task=await db.task.create({data:{ownerId:legacyOwner,title:'旧事项',recordDate:'2092-01-01'}});const groupId=randomUUID();
 const content:EditorNode={type:'doc',content:[{type:'recordGroup',attrs:{groupId,nodeId:randomUUID()},content:[{type:'taskReference',attrs:{nodeId:randomUUID(),taskId:task.id}}]}]};await transact(legacyOwner,tx=>s.syncReferences(tx,legacyOwner,doc.id,content));
 await db.userSetting.update({where:{ownerId:legacyOwner},data:{dailyPlanFolderId:null}});await expect(repairPlanCompatibility(legacyOwner)).rejects.toThrow('文件夹');
 expect((await s.getDocument(legacyOwner,doc.id)).content).toEqual(content);expect(await db.documentTask.count({where:{documentId:doc.id}})).toBe(1);expect(await db.viewPreference.count({where:{ownerId:legacyOwner,contextKey:'plan-compatibility-v1'}})).toBe(0);
 await db.userSetting.update({where:{ownerId:legacyOwner},data:{dailyPlanFolderId:settings.dailyPlanFolderId}});await repairPlanCompatibility(legacyOwner);expect(JSON.stringify((await s.getDocument(legacyOwner,doc.id)).content)).not.toContain('recordGroup');
});
it('改期保留的连接随归属框转普通清单而失效，重新引用和撤销不丢连接',async()=>{
 const {s,task}=await newTask('2093-05-01');const moved=await s.updateTask(ownerId,task.id,{expectedVersion:task.version,recordDate:'2093-05-02'});const id=moved.dailyDocumentId!;const doc=await s.getDocument(ownerId,id);
 const {convertGroup}=await import('../../apps/api/src/services/convert-group.js');const {queryTasks}=await import('../../apps/api/src/services/scope.js');const content=doc.content as unknown as EditorNode;const index=content.content!.findIndex(n=>n.type==='recordGroup');
 await convertGroup(ownerId,id,index,doc.version,'plain');expect((await queryTasks(ownerId,'records',{q:task.title})).data.some(t=>t.id===task.id)).toBe(false);
 const plain=await s.getDocument(ownerId,id);await s.saveDocument(ownerId,id,doc.content,plain.version);expect((await queryTasks(ownerId,'records',{q:task.title})).data.some(t=>t.id===task.id)).toBe(true);
});
it('习惯框转普通清单后重开不补回，文字与原执行数据保留',async()=>{
 const s=await services();const {documentId}=await s.ensureDaily(ownerId,'2093-06-01');const original=await s.getDocument(ownerId,documentId);const {convertGroup}=await import('../../apps/api/src/services/convert-group.js');const content=original.content as unknown as EditorNode;await convertGroup(ownerId,documentId,content.content!.findIndex(n=>n.type==='recordGroup'),original.version,'plain');
 await s.ensureDaily(ownerId,'2093-06-01');const after=await s.getDocument(ownerId,documentId);expect(after.tasks).toHaveLength(0);expect(JSON.stringify(after.content)).toContain(original.tasks[0].title);
 const {db}=await import('../../apps/api/src/db/index.js');expect(await db.task.count({where:{id:{in:original.tasks.map(t=>t.id)},deletedAt:null}})).toBe(original.tasks.length);
 await s.saveDocument(ownerId,documentId,original.content,after.version);expect((await s.getDocument(ownerId,documentId)).tasks.map(t=>t.id).sort()).toEqual(original.tasks.map(t=>t.id).sort());
});
it('文档删除历史原子恢复完成状态、用时和顺序，重做可重试，失败整体回滚',async()=>{
 const {s,documentId,task}=await newTask('2093-07-01','键盘删除原文');
 await s.updateTask(ownerId,task.id,{expectedVersion:task.version,completed:true,progressPercent:72,reflection:'保留说明'});
 await s.manualDuration(ownerId,task.id,'12');
 const original=await s.getDocument(ownerId,documentId);const content=structuredClone(original.content) as unknown as EditorNode;
 const strip=(node:EditorNode)=>{node.content=node.content?.filter(n=>n.attrs?.taskId!==task.id);node.content?.forEach(strip);};strip(content);
 const {queryTasks}=await import('../../apps/api/src/services/scope.js');
 let saved=await s.saveDocument(ownerId,documentId,content,original.version,randomUUID(),[task.id]);
 for(const view of ['calendar','records'] as const)expect((await queryTasks(ownerId,view,{q:'键盘删除原文'})).data.some(t=>t.id===task.id)).toBe(false);
 saved=await s.saveDocument(ownerId,documentId,original.content,saved.version,randomUUID());
 const restored=saved.tasks.find(t=>t.id===task.id)!;expect(restored).toMatchObject({title:'键盘删除原文',completed:true,progressPercent:72,reflection:'保留说明',actualSeconds:720,dailyDocumentId:documentId});
 expect(saved.content).toEqual(original.content);
 for(const view of ['calendar','records'] as const)expect((await queryTasks(ownerId,view,{q:'键盘删除原文'})).data.some(t=>t.id===task.id)).toBe(true);
 const mutation=randomUUID();saved=await s.saveDocument(ownerId,documentId,content,saved.version,mutation,[task.id]);
 await s.saveDocument(ownerId,documentId,content,saved.version-1,mutation,[task.id]);
 await expect(s.saveDocument(ownerId,documentId,original.content,saved.version,randomUUID(),[task.id])).rejects.toThrow('仍在文档');
 expect((await s.getDocument(ownerId,documentId)).version).toBe(saved.version);
 expect((await s.getDocument(ownerId,documentId)).tasks.some(t=>t.id===task.id)).toBe(false);
});

it('总记录允许当天空白行，先填用时与日期也可保存；其他入口仍要求标题',async()=>{
 const s=await services();const task=await s.createTask(ownerId,{title:'',recordDate:'2099-12-01',directRecords:true});
 expect(task).toMatchObject({title:'',recordDate:'2099-12-01',estimatedMinutes:null,progressPercent:null,hasRecordedTime:false,reflection:null,tags:[],linkedDocumentId:null,customValues:{},completed:false});
 const timed=await s.manualDuration(ownerId,task.id,'12');const moved=await s.updateTask(ownerId,task.id,{expectedVersion:timed.version,recordDate:'2099-12-02'});
 expect(moved).toMatchObject({id:task.id,title:'',recordDate:'2099-12-02',actualSeconds:720});
 const {queryTasks}=await import('../../apps/api/src/services/scope.js');expect((await queryTasks(ownerId,'records',{start:'2099-12-02',end:'2099-12-02'})).data).toEqual(expect.arrayContaining([expect.objectContaining({id:task.id,title:'',actualSeconds:720})]));
 await expect(s.createTask(ownerId,{title:'',directCalendar:true})).rejects.toThrow('请输入事项标题');
 const doc=await s.getDocument(ownerId,moved.dailyDocumentId!);await expect(s.createTask(ownerId,{title:'',directRecords:true,documentId:moved.dailyDocumentId!,groupId:doc.groups[0].id,expectedDocumentVersion:doc.version})).rejects.toThrow();
});

it('文档草稿原子创建及改名，过期事项版本不会覆盖其他入口',async()=>{
 const s=await services();const {documentId}=await s.ensureDaily(ownerId,'2092-07-01');let doc=await s.getDocument(ownerId,documentId);const id=randomUUID();
 let content=structuredClone(doc.content) as unknown as EditorNode;content.content!.find(n=>n.type==='recordGroup')!.content!.push({type:'taskReference',attrs:{nodeId:randomUUID(),taskId:id,draftTitle:'自动同步'}});
 doc=await s.saveDocument(ownerId,documentId,content,doc.version);let task=doc.tasks.find(t=>t.id===id)!;expect(task.title).toBe('自动同步');expect(task.habitId).toBeNull();
 content=structuredClone(doc.content) as unknown as EditorNode;const ref=content.content!.find(n=>n.type==='recordGroup')!.content!.find(n=>n.attrs?.taskId===id)!;ref.attrs={...ref.attrs,draftTitle:'改名同步',draftVersion:task.version};
 doc=await s.saveDocument(ownerId,documentId,content,doc.version);task=doc.tasks.find(t=>t.id===id)!;expect(task.title).toBe('改名同步');expect(JSON.stringify(doc.content)).not.toContain('draftTitle');
 content=structuredClone(doc.content) as unknown as EditorNode;content.content!.find(n=>n.type==='recordGroup')!.content!.find(n=>n.attrs?.taskId===id)!.attrs={...ref.attrs,draftTitle:'旧草稿',draftVersion:task.version};
 await s.updateTask(ownerId,id,{expectedVersion:task.version,title:'其他入口更新'});const fresh=await s.getDocument(ownerId,documentId);
 await expect(s.saveDocument(ownerId,documentId,content,fresh.version)).rejects.toThrow('事项已更新');expect((await s.getDocument(ownerId,documentId)).tasks.find(t=>t.id===id)?.title).toBe('其他入口更新');
});

it('清除日期保留独立记录，撤销恢复原来源，不遗留额外直接标记',async()=>{
 const {s,task,documentId}=await newTask('2092-09-01');const cleared=await s.updateTask(ownerId,task.id,{expectedVersion:task.version,recordDate:null,confirmClearDate:true});expect(cleared).toMatchObject({directCalendar:true,directRecords:true,dailyDocumentId:null});const {undoTaskMutation}=await import('../../apps/api/src/services/tasks.js');const restored=await undoTaskMutation(ownerId,cleared.undoToken!);expect(restored).toMatchObject({directCalendar:false,directRecords:false,dailyDocumentId:documentId});await s.trashNode(ownerId,documentId);const {queryTasks}=await import('../../apps/api/src/services/scope.js');expect((await queryTasks(ownerId,'records',{q:task.title})).data.some(t=>t.id===task.id)).toBe(false);
});
