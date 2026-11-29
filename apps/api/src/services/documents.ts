import { randomUUID, createHash } from 'node:crypto';
import { db, transact, type Tx } from '../db/index.js';
import { activeNodeIds, emptyContent, fail, json, ownedNode, validateContent, walk } from './common.js';
import { taskInclude, toDTO } from './scope.js';
import type { EditorNode } from '../../../../packages/contracts/index.js';
import { defaultDocumentName } from './filename-prefix.js';
import { today } from '../../../../packages/date/index.js';

export async function syncReferences(tx: Tx, ownerId: string, documentId: string, content: EditorNode) {
  const doc = await tx.document.findUniqueOrThrow({ where: { nodeId: documentId } });
  const groups: { id: string; nodeId: string; tasks: string[];calendarEnabled?:boolean;recordsEnabled?:boolean }[] = [];
  walk(content, (n, group) => {
    if (n.type === 'recordGroup') {
      const groupId = String(n.attrs?.groupId ?? randomUUID()); const nodeId = String(n.attrs?.nodeId ?? randomUUID());
      n.attrs = { ...n.attrs, groupId, nodeId }; groups.push({ id: groupId, nodeId, tasks: [],calendarEnabled:typeof n.attrs.calendarEnabled==='boolean'?n.attrs.calendarEnabled:undefined,recordsEnabled:typeof n.attrs.recordsEnabled==='boolean'?n.attrs.recordsEnabled:undefined });
    }
    if (n.type === 'taskReference') {
      if (!group) fail('BAD_REFERENCE', '事项引用必须位于参与记录组');
      const found = groups.find(g => g.id === group.attrs?.groupId); if (!found) fail('BAD_REFERENCE', '找不到参与组');
      const taskId = String(n.attrs?.taskId); if (groups.some(g => g.tasks.includes(taskId))) fail('DUPLICATE_REFERENCE', '同一文档不能重复引用同一事项');
      found.tasks.push(taskId);
      n.attrs = { nodeId: String(n.attrs?.nodeId ?? randomUUID()), taskId };
    }
  });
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
  walk(result, n => { if (n.type === 'taskReference') ids.push(String(n.attrs?.taskId)); });
  const groupIds:string[]=[];walk(result,n=>{if(n.type==='recordGroup')groupIds.push(String(n.attrs?.groupId));});const groups=await tx.recordGroup.findMany({where:{id:{in:groupIds},document:{node:{ownerId}}}});walk(result,n=>{if(n.type==='recordGroup'){const group=groups.find(g=>g.id===n.attrs?.groupId);if(group)n.attrs={...n.attrs,calendarEnabled:group.calendarEnabled,recordsEnabled:group.recordsEnabled};}});
  const tasks = await tx.task.findMany({ where: { ownerId, id: { in: ids }, deletedAt: null }, include: { tags: { include: { tag: true } } } });
  const prune = (node: EditorNode) => { if (node.content) node.content = node.content.filter(n => n.type !== 'taskReference' || tasks.some(t => t.id === n.attrs?.taskId && (!forTemplate || !t.habitId))); node.content?.forEach(prune); };
  prune(result);
  walk(result, n => { if (n.type === 'taskReference') { const t = tasks.find(t => t.id === n.attrs?.taskId); n.type = 'taskBlueprint'; n.attrs = { title: t?.title ?? '', estimatedMinutes: t?.estimatedMinutes ?? null, estimatedRaw: t?.estimatedRaw ?? null, tags: t?.tags.map(t => t.tag.name) ?? [] }; } });
  return result;
}
export async function createNodeIn(tx: Tx, ownerId: string, input: { kind: string; parentId?: string | null; title?: string; recordDate?: string | null; useFolderTemplate?: boolean; templateId?: string }) {
  if(input.kind==='document'&&!input.parentId){const folder=await tx.node.findFirst({where:{ownerId,kind:'folder',parentId:null,title:'文档',deletedAt:null}});if(!folder)fail('NO_FOLDER','请先创建或选择文件夹');input={...input,parentId:folder.id};}
  if (input.parentId && (await ownedNode(tx, ownerId, input.parentId)).kind !== 'folder') fail('NOT_FOLDER','只能在文件夹内创建内容');
  const folder = input.parentId ? await tx.folderSetting.findUnique({ where: { nodeId: input.parentId } }) : null;
  const templateId = input.templateId ?? (input.useFolderTemplate !== false && folder?.templateEnabled ? folder.defaultTemplateId : null);
  const tpl = input.kind === 'document' && templateId ? await tx.template.findFirst({ where: { id: templateId, ownerId } }) : null;
  if (input.templateId && !tpl) fail('NOT_FOUND', '模板不存在', 404);
  const node = await tx.node.create({ data: { ownerId, kind: input.kind, parentId: input.parentId, title: input.title ?? (input.kind === 'folder' ? '新文件夹' : defaultDocumentName('未命名',today((await tx.user.findUniqueOrThrow({where:{id:ownerId}})).timezone),folder)), position: Date.now() } });
  if (input.kind === 'folder') await tx.folderSetting.create({ data: { nodeId: node.id } });
  else {
    const date = input.recordDate ?? null;
    const content = tpl ? await instantiate(tx, ownerId, tpl.blueprint as unknown as EditorNode, date) : emptyContent();
    await tx.document.create({ data: { nodeId: node.id, content: json(content), includeHabits: tpl?.includeHabitsDefault ?? false, calendarDefault: tpl?.calendarDefault ?? false, recordsDefault: tpl?.recordsDefault ?? false, templateOriginId: tpl?.id } });
    await syncReferences(tx, ownerId, node.id, content);
  }
  return node;
}
export const createNode = (ownerId: string, input: Parameters<typeof createNodeIn>[2]) => transact(ownerId, tx => createNodeIn(tx, ownerId, input));
export async function getDocument(ownerId: string, id: string) {
  await ownedNode(db, ownerId, id);
  const doc = await db.document.findUniqueOrThrow({ where: { nodeId: id }, include: { groups: true, references: { include: { task: { include: taskInclude } } } } });
  const plan=await db.dailyPlanIndex.findFirst({where:{ownerId,documentId:id}});const { references, ...rest } = doc; return { ...rest, planDate:plan?.recordDate??null, tasks: await Promise.all(references.filter(r => !r.task.deletedAt).map(r => toDTO(db, r.task))) };
}
export async function saveDocument(ownerId: string, id: string, content: unknown, expectedVersion: number, clientMutationId?: string) {
  return transact(ownerId, async tx => {
    await ownedNode(tx, ownerId, id); const clean = validateContent(content);
    const contentHash = createHash('sha256').update(JSON.stringify(content)).digest('hex');
    if (clientMutationId) {
      const prior = await tx.documentMutation.findUnique({ where: { documentId_clientMutationId: { documentId: id, clientMutationId } } });
      if (prior) {
        if (prior.contentHash !== contentHash) fail('IDEMPOTENCY_MISMATCH', '相同保存标识不能提交不同内容');
        return { ...await tx.document.findUniqueOrThrow({ where: { nodeId: id } }), groups: await tx.recordGroup.findMany({where:{documentId:id}}), version: prior.version };
      }
    }
    const changed = await tx.document.updateMany({ where: { nodeId: id, version: expectedVersion }, data: { version: { increment: 1 } } });
    if (!changed.count) fail('VERSION_CONFLICT', '文档已在另一窗口修改。草稿已保留，请重新载入后处理。', 409);
    await syncReferences(tx, ownerId, id, clean);
    if (clientMutationId) await tx.documentMutation.create({ data: { documentId: id, ownerId, clientMutationId, version: expectedVersion + 1, contentHash } });
    return { ...await tx.document.findUniqueOrThrow({ where: { nodeId: id } }), groups: await tx.recordGroup.findMany({where:{documentId:id}}) };
  });
}
export async function moveNode(ownerId: string, id: string, patch: { title?: string; parentId?: string | null; position?: number }) {
  return transact(ownerId, async tx => { const moving=await ownedNode(tx, ownerId, id);if(moving.kind==='document'&&patch.parentId===null)fail('NO_FOLDER','文档必须放入文件夹');
    if(patch.parentId&&(await ownedNode(tx,ownerId,patch.parentId)).kind!=='folder')fail('NOT_FOLDER','只能移动到文件夹');let p = patch.parentId; while (p) { if (p === id) fail('CYCLE', '不能移动到自身或子级'); const ancestor = await ownedNode(tx, ownerId, p); p = ancestor.parentId; }
    return tx.node.update({ where: { id }, data: patch });
  });
}
export async function trashNode(ownerId: string, id: string, restore = false) {
  return transact(ownerId, async tx => { const node = await ownedNode(tx, ownerId, id, true);
    if (restore && node.parentId && !(await activeNodeIds(tx, ownerId)).has(node.parentId)) fail('PARENT_IN_TRASH', '请先恢复上级文件夹');
    return tx.node.update({ where: { id }, data: { deletedAt: restore ? null : new Date() } });
  });
}
export async function duplicateDocument(ownerId: string, id: string) {
  return transact(ownerId, async tx => { const node = await ownedNode(tx, ownerId, id); const doc = await tx.document.findUniqueOrThrow({ where: { nodeId: id } });
    const copy = await createNodeIn(tx, ownerId, { kind: 'document', parentId: node.parentId, title: `${node.title}（副本）`, useFolderTemplate: false });
    const content = await instantiate(tx, ownerId, await blueprintOf(tx, ownerId, doc.content as unknown as EditorNode), null);
    await tx.document.update({ where: { nodeId: copy.id }, data: { content: json(content), calendarDefault: doc.calendarDefault, recordsDefault: doc.recordsDefault, includeHabits: false } });
    await syncReferences(tx, ownerId, copy.id, content); return copy;
  });
}
