import { randomUUID, createHash } from 'node:crypto';
import { db, transact, type Tx } from '../db/index.js';
import { activeNodeIds, emptyContent, fail, json, ownedNode, validateContent, walk } from './common.js';
import { taskInclude, toDTO } from './scope.js';
import type { EditorNode } from '../../../../packages/contracts/index.js';
import { defaultDocumentName } from './filename-prefix.js';
import { bindPlainTodos } from './plain-todos.js';
import { applyConnections } from './connections.js';
import { today } from '../../../../packages/date/index.js';

export async function syncReferences(tx: Tx, ownerId: string, documentId: string, content: EditorNode) {
  const doc = await tx.document.findUniqueOrThrow({ where: { nodeId: documentId } });
  await bindPlainTodos(tx,ownerId,documentId,content);
  const groups: { id: string; nodeId: string; tasks: string[];calendarEnabled?:boolean;recordsEnabled?:boolean }[] = [];
  const collect=(n:EditorNode,parent?:string)=>{
    let groupId=parent;
    if(n.type==='recordGroup'||(n.type==='taskList'&&n.attrs?.groupId)){
      groupId=String(n.attrs?.groupId??randomUUID());const nodeId=String(n.attrs?.nodeId??randomUUID());n.attrs={...n.attrs,groupId,nodeId};groups.push({id:groupId,nodeId,tasks:[],calendarEnabled:typeof n.attrs.calendarEnabled==='boolean'?n.attrs.calendarEnabled:undefined,recordsEnabled:typeof n.attrs.recordsEnabled==='boolean'?n.attrs.recordsEnabled:undefined});
    }
    if(n.type==='taskReference'||(n.type==='taskItem'&&n.attrs?.taskId)){
      const found=groups.find(g=>g.id===groupId);if(!found)fail('BAD_REFERENCE','事项引用必须位于内容组');const taskId=String(n.attrs?.taskId);if(groups.some(g=>g.tasks.includes(taskId)))fail('DUPLICATE_REFERENCE','同一文档不能重复引用同一事项');found.tasks.push(taskId);
      if(n.type==='taskReference')n.attrs={nodeId:String(n.attrs?.nodeId??randomUUID()),taskId};
    }
    for(const child of n.content??[])collect(child,groupId);
  };collect(content);
  const taskIds = groups.flatMap(g => g.tasks);
  const ownCount = await tx.task.count({ where: { id: { in: taskIds }, ownerId } });
  if (ownCount !== taskIds.length) fail('BAD_REFERENCE', '事项引用无权限');
  for (const g of groups) {
    const existing = await tx.recordGroup.findUnique({ where: { id: g.id } });
    if (existing && existing.documentId !== documentId) fail('BAD_REFERENCE', '参与组属于其他文档');
    await tx.recordGroup.upsert({ where: { id: g.id }, create: { id: g.id, documentId, nodeIdInEditor: g.nodeId, calendarEnabled: g.calendarEnabled??doc.calendarDefault, recordsEnabled: g.recordsEnabled??doc.recordsDefault }, update: { nodeIdInEditor: g.nodeId } });
  }
  await tx.documentTask.deleteMany({ where: { documentId } });
  for (const g of groups) if (g.tasks.length) await tx.documentTask.createMany({ data: g.tasks.map((taskId, position) => ({ documentId, taskId, groupId: g.id, position })) });
  await tx.recordGroup.deleteMany({ where: { documentId, id: { notIn: groups.map(g => g.id) } } });
  await tx.document.update({ where: { nodeId: documentId }, data: { content: json(content) } });
}
export async function instantiate(tx: Tx, ownerId: string, blueprint: EditorNode, recordDate: string | null): Promise<EditorNode> {
  const result = structuredClone(blueprint);
  const pending: Promise<void>[] = [];
  walk(result, n => {
    if (n.attrs?.nodeId) n.attrs.nodeId = randomUUID();
    if(n.type==='taskItem')n.attrs={...n.attrs,checked:false};
    if (n.type === 'recordGroup') n.attrs = { ...n.attrs, nodeId: randomUUID(), groupId: randomUUID() };
    if (n.type === 'taskBlueprint') {
      const attrs = n.attrs ?? {}; const taskId = randomUUID();
      pending.push(tx.task.create({ data: { id: taskId, ownerId, title: String(attrs.title ?? ''), recordDate, estimatedMinutes: typeof attrs.estimatedMinutes === 'number' ? attrs.estimatedMinutes : null, estimatedRaw: typeof attrs.estimatedRaw === 'string' ? attrs.estimatedRaw : null } }).then(async task => {
        if (Array.isArray(attrs.tags)) for (const name of attrs.tags) { const tag = await tx.tag.upsert({ where: { ownerId_name: { ownerId, name: String(name) } }, create: { ownerId, name: String(name) }, update: {} }); await tx.taskTag.create({ data: { taskId: task.id, tagId: tag.id } }); }
      }));
      n.type = 'taskReference'; n.attrs = { nodeId: randomUUID(), taskId }; delete n.content;
    }
  });
  await Promise.all(pending); return result;
}
export async function blueprintOf(tx: Tx, ownerId: string, content: EditorNode, forTemplate = false) {
  const result = structuredClone(content); const ids: string[] = [];
  walk(result, n => { if (n.type === 'taskReference'||n.type==='taskItem'&&n.attrs?.taskId) ids.push(String(n.attrs?.taskId)); });
  const groupIds:string[]=[];walk(result,n=>{if(n.type==='recordGroup')groupIds.push(String(n.attrs?.groupId));});const groups=await tx.recordGroup.findMany({where:{id:{in:groupIds},document:{node:{ownerId}}}});walk(result,n=>{if(n.type==='recordGroup'){const group=groups.find(g=>g.id===n.attrs?.groupId);if(group)n.attrs={...n.attrs,calendarEnabled:group.calendarEnabled,recordsEnabled:group.recordsEnabled};}});
  const tasks = await tx.task.findMany({ where: { ownerId, id: { in: ids }, deletedAt: null }, include: { tags: { include: { tag: true } } } });
  const prune = (node: EditorNode) => { if (node.content) node.content = node.content.filter(n => n.type !== 'taskReference' || tasks.some(t => t.id === n.attrs?.taskId && (!forTemplate || !t.habitId))); node.content?.forEach(prune); };
  prune(result);
  walk(result, n => { if (n.type === 'taskReference') { const t = tasks.find(t => t.id === n.attrs?.taskId); n.type = 'taskBlueprint'; n.attrs = { title: t?.title ?? '', estimatedMinutes: t?.estimatedMinutes ?? null, estimatedRaw: t?.estimatedRaw ?? null, tags: t?.tags.map(t => t.tag.name) ?? [] }; } });
  walk(result,n=>{if(n.type==='taskList'&&n.attrs){delete n.attrs.groupId;delete n.attrs.nodeId;}if(n.type==='taskItem'&&n.attrs){const task=tasks.find(task=>task.id===n.attrs?.taskId);delete n.attrs.taskId;delete n.attrs.nodeId;n.attrs.checked=false;if(task&&n.content?.[0]?.type==='paragraph'){const paragraph=n.content[0];const current=paragraph.content?.map(child=>child.text??'').join('')??'';if(current!==task.title)paragraph.content=task.title?[{type:'text',text:task.title}]:[];}}});
  return result;
}
export async function createNodeIn(tx: Tx, ownerId: string, input: { kind: string; parentId?: string | null; title?: string; recordDate?: string | null; useFolderTemplate?: boolean; templateId?: string; suppressConnections?:boolean }) {
  if(input.kind==='document'&&!input.parentId){const folder=await tx.node.findFirst({where:{ownerId,kind:'folder',parentId:null,title:'文档',deletedAt:null}});if(!folder)fail('NO_FOLDER','请先创建或选择文件夹');input={...input,parentId:folder.id};}
  if (input.parentId && (await ownedNode(tx, ownerId, input.parentId)).kind !== 'folder') fail('NOT_FOLDER','只能在文件夹内创建内容');
  const folder = input.parentId ? await tx.folderSetting.findUnique({ where: { nodeId: input.parentId } }) : null;
  const templateId = input.templateId ?? (input.useFolderTemplate !== false && folder?.templateEnabled ? folder.defaultTemplateId : null);
  const tpl = input.kind === 'document' && templateId ? await tx.template.findFirst({ where: { id: templateId, ownerId } }) : null;
  if (input.templateId && !tpl) fail('NOT_FOUND', '模板不存在', 404);
  const node = await tx.node.create({ data: { ownerId, kind: input.kind, parentId: input.parentId, title: input.title ?? (input.kind === 'folder' ? '新文件夹' : defaultDocumentName(null,today((await tx.user.findUniqueOrThrow({where:{id:ownerId}})).timezone),folder)), position: Date.now() } });
  if (input.kind === 'folder') await tx.folderSetting.create({ data: { nodeId: node.id } });
  else {
    const date = input.recordDate ?? null;
    const content = tpl ? await instantiate(tx, ownerId, tpl.blueprint as unknown as EditorNode, date) : emptyContent();
    await tx.document.create({ data: { nodeId: node.id, content: json(content), includeHabits: tpl?.includeHabitsDefault ?? false, calendarDefault: tpl?.calendarDefault ?? false, recordsDefault: tpl?.recordsDefault ?? false,calendarBase:tpl?.calendarDefault??false,recordsBase:tpl?.recordsDefault??false, templateOriginId: tpl?.id } });
    if(input.suppressConnections)await tx.nodeConnection.create({data:{nodeId:node.id,calendar:false,records:false}});
    await applyConnections(tx,ownerId,node.id);
  }
  return node;
}
/**
 * 打开模板编辑文档。
 * 同一模板只保留一个编辑文档：已存在则直接返回（内容含上次修改），不存在才创建。
 * 该文档保存时通过 templateOriginId 回写 Template.blueprint。
 */
export async function ensureTemplateEditor(ownerId: string, templateId: string) {
  return transact(ownerId, async tx => {
    const tpl = await tx.template.findFirst({ where: { id: templateId, ownerId } });
    if (!tpl) fail('NOT_FOUND', '模板不存在', 404);
    const existing = await tx.document.findFirst({
      where: { templateOriginId: templateId, node: { ownerId, kind: 'document', deletedAt: null } },
      include: { node: true },
    });
    if (existing) return existing.node;
    return createNodeIn(tx, ownerId, { kind: 'document', title: `${tpl.name} · 编辑模板`, templateId });
  });
}

export const createNode = (ownerId: string, input: Parameters<typeof createNodeIn>[2]) => transact(ownerId, tx => createNodeIn(tx, ownerId, input));
export const getDocument=(ownerId:string,id:string)=>getDocumentIn(db,ownerId,id);
export async function getDocumentIn(tx:Tx,ownerId: string, id: string) {
  await ownedNode(tx, ownerId, id);
  const doc = await tx.document.findUniqueOrThrow({ where: { nodeId: id }, include: { groups: true, references: { include: { task: { include: taskInclude } } } } });
  const plan=await tx.dailyPlanIndex.findFirst({where:{ownerId,documentId:id}});const { references, ...rest } = doc; return { ...rest, planDate:plan?.recordDate??null, tasks: await Promise.all(references.filter(r => !r.task.deletedAt).map(r => toDTO(tx, r.task))) };
}
export async function saveDocument(ownerId: string, id: string, content: unknown, expectedVersion: number, clientMutationId?: string) {
  return transact(ownerId, async tx => {
    await ownedNode(tx, ownerId, id); const clean = validateContent(content);
    const contentHash = createHash('sha256').update(JSON.stringify(content)).digest('hex');
    if (clientMutationId) {
      const prior = await tx.documentMutation.findUnique({ where: { documentId_clientMutationId: { documentId: id, clientMutationId } } });
      if (prior) {
        if (prior.contentHash !== contentHash) fail('IDEMPOTENCY_MISMATCH', '相同保存标识不能提交不同内容');
        return {...await getDocumentIn(tx,ownerId,id),version:prior.version};
      }
    }
    const changed = await tx.document.updateMany({ where: { nodeId: id, version: expectedVersion }, data: { version: { increment: 1 } } });
    if (!changed.count) fail('VERSION_CONFLICT', '文档已在另一窗口修改。草稿已保留，请重新载入后处理。', 409);
    const previousHabitRefs=await tx.documentTask.findMany({where:{documentId:id,task:{habitId:{not:null}}},select:{taskId:true}});
    await syncReferences(tx, ownerId, id, clean);
    const currentRefs=new Set((await tx.documentTask.findMany({where:{documentId:id},select:{taskId:true}})).map(ref=>ref.taskId));
    const contextKey=`document-habit-exclusions:${id}`;
    const priorExclusions=await tx.viewPreference.findUnique({where:{ownerId_contextKey:{ownerId,contextKey}}});
    const excluded=new Set(((priorExclusions?.settings as {taskIds?:string[]}|undefined)?.taskIds??[]));
    for(const ref of previousHabitRefs)if(!currentRefs.has(ref.taskId))excluded.add(ref.taskId);
    for(const taskId of currentRefs)excluded.delete(taskId);
    if(excluded.size||priorExclusions)await tx.viewPreference.upsert({where:{ownerId_contextKey:{ownerId,contextKey}},create:{ownerId,contextKey,settings:{taskIds:[...excluded]}},update:{settings:{taskIds:[...excluded]}}});
    // 模板编辑文档：保存时把内容写回模板，保证“编辑模板”真的修改模板本身
    const editing = await tx.document.findUnique({ where: { nodeId: id }, select: { templateOriginId: true } });
    if (editing?.templateOriginId) {
      const blueprint = await blueprintOf(tx, ownerId, clean as unknown as EditorNode, true);
      await tx.template.updateMany({
        where: { id: editing.templateOriginId, ownerId },
        data: { blueprint: json(blueprint), version: { increment: 1 } },
      });
    }
    if (clientMutationId) await tx.documentMutation.create({ data: { documentId: id, ownerId, clientMutationId, version: expectedVersion + 1, contentHash } });
    return getDocumentIn(tx,ownerId,id);
  });
}
export async function moveNode(ownerId: string, id: string, patch: { title?: string; parentId?: string | null; position?: number }) {
  return transact(ownerId, async tx => { const moving=await ownedNode(tx, ownerId, id);if(moving.kind==='document'&&patch.parentId===null)fail('NO_FOLDER','文档必须放入文件夹');
    if(patch.parentId&&(await ownedNode(tx,ownerId,patch.parentId)).kind!=='folder')fail('NOT_FOLDER','只能移动到文件夹');let p = patch.parentId; while (p) { if (p === id) fail('CYCLE', '不能移动到自身或子级'); const ancestor = await ownedNode(tx, ownerId, p); p = ancestor.parentId; }
    const updated=await tx.node.update({where:{id},data:patch});if(patch.parentId!==undefined)await applyConnections(tx,ownerId,id);return updated;
  });
}
export async function trashNode(ownerId: string, id: string, restore = false) {
  return transact(ownerId, async tx => { const node = await ownedNode(tx, ownerId, id, true);
    if (restore && node.parentId && !(await activeNodeIds(tx, ownerId)).has(node.parentId)) fail('PARENT_IN_TRASH', '请先恢复上级文件夹');
    const updated=await tx.node.update({where:{id},data:{deletedAt:restore?null:new Date()}});if(restore)await applyConnections(tx,ownerId,id);return updated;
  });
}
export async function duplicateDocument(ownerId: string, id: string) {
  return transact(ownerId, async tx => { const node = await ownedNode(tx, ownerId, id); const doc = await tx.document.findUniqueOrThrow({ where: { nodeId: id } });
    const copy = await createNodeIn(tx, ownerId, { kind: 'document', parentId: node.parentId, title: `${node.title}（副本）`, useFolderTemplate: false });
    const content = await instantiate(tx, ownerId, await blueprintOf(tx, ownerId, doc.content as unknown as EditorNode), null);
    await tx.document.update({ where: { nodeId: copy.id }, data: { content: json(content), calendarDefault: doc.calendarDefault, recordsDefault: doc.recordsDefault,calendarBase:doc.calendarDefault,recordsBase:doc.recordsDefault, includeHabits: false } });
    await syncReferences(tx, ownerId, copy.id, content);await applyConnections(tx,ownerId,copy.id); return copy;
  });
}
