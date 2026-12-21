import {planHabitIssues} from './habit-status.js';
import { randomUUID, createHash } from 'node:crypto';
import { db, transact, type Tx } from '../db/index.js';
import { activeNodeIds, emptyContent, fail, json, ownedNode, validateContent } from './common.js';
import { taskInclude, toDTO } from './scope.js';
import type { EditorNode } from '../../../../packages/contracts/index.js';
import { defaultDocumentName } from './filename-prefix.js';
import { syncTaskDeletionHistory } from './document-task-history.js';
import { syncPlanMembership } from './connections.js';
import { today } from '../../../../packages/date/index.js';
import { withoutMarkdownSource } from '../../../../packages/editor/project.js';

export async function syncReferences(tx: Tx, ownerId: string, documentId: string, content: EditorNode) {
  await tx.document.findUniqueOrThrow({where:{nodeId:documentId},select:{nodeId:true}});
  const plan=await tx.dailyPlanIndex.findFirst({where:{ownerId,documentId}});
  const automatic=!!plan;
  // Body checklists never bind business tasks.
  const stripBodyBindings = (node: EditorNode) => {
    if (node.type === 'taskList' || node.type === 'taskItem') {
      if (node.attrs) { delete node.attrs.taskId; delete node.attrs.groupId; }
    }
    node.content?.forEach(stripBodyBindings);
  };
  stripBodyBindings(content);
  const groups: { id: string; nodeId: string; tasks: string[] }[] = [];
  const collect=(n:EditorNode,parent?:string)=>{
    let groupId=parent;
    if(n.type==='recordGroup'){
      groupId=String(n.attrs?.groupId??randomUUID());const nodeId=String(n.attrs?.nodeId??randomUUID());n.attrs={...n.attrs,groupId,nodeId};delete n.attrs.calendarEnabled;delete n.attrs.recordsEnabled;groups.push({id:groupId,nodeId,tasks:[]});
    }
    if(n.type==='taskReference'){
      const found=groups.find(g=>g.id===groupId);if(!found)fail('BAD_REFERENCE','事项引用必须位于内容组');const taskId=String(n.attrs?.taskId);if(groups.some(g=>g.tasks.includes(taskId)))fail('DUPLICATE_REFERENCE','同一文档不能重复引用同一事项');found.tasks.push(taskId);
      if(n.type==='taskReference')n.attrs={nodeId:String(n.attrs?.nodeId??randomUUID()),taskId,...(typeof n.attrs?.draftTitle==='string'?{draftTitle:n.attrs.draftTitle,draftVersion:n.attrs.draftVersion}:{})};
    }
    for(const child of n.content??[])collect(child,groupId);
  };collect(content);
  const drafts: {id:string;title:string;version:unknown}[]=[];
  const findDrafts=(n:EditorNode)=>{if(n.type==='taskReference'&&typeof n.attrs?.draftTitle==='string'){drafts.push({id:String(n.attrs.taskId),title:n.attrs.draftTitle,version:n.attrs.draftVersion});delete n.attrs.draftTitle;delete n.attrs.draftVersion;}n.content?.forEach(findDrafts);};findDrafts(content);
  if(drafts.length){
    const plan=await tx.dailyPlanIndex.findFirst({where:{ownerId,documentId}});if(!plan)fail('NOT_DAILY_PLAN','普通文档不支持计划框');
    for(const draft of drafts){
      if(draft.title.length>10000)fail('BAD_TITLE','请输入有效事项标题');
      const existing=await tx.task.findUnique({where:{id:draft.id}});
      if(existing){
        if(existing.ownerId!==ownerId)fail('BAD_REFERENCE','事项引用无权限');
        if(existing.title!==draft.title){
          if(existing.deletedAt||draft.version!==existing.version)fail('VERSION_CONFLICT','事项已更新，请保留草稿并重新载入后再编辑',409);
          await tx.task.update({where:{id:draft.id,version:existing.version},data:{title:draft.title,version:{increment:1}}});
        }
      }else{
        // 新事项仍必须有标题；已有事项允许把标题清空，作为一次正常的标题修改。
        if(!draft.title.trim())fail('BAD_TITLE','请输入有效事项标题');
        await tx.task.create({data:{id:draft.id,ownerId,title:draft.title,recordDate:plan.recordDate,dailyDocumentId:documentId}});
      }
    }
  }
  const taskIds = groups.flatMap(g => g.tasks);
  const ownCount = await tx.task.count({ where: { id: { in: taskIds }, ownerId } });
  if (ownCount !== taskIds.length) fail('BAD_REFERENCE', '事项引用无权限');
  for (const g of groups) {
    const existing = await tx.recordGroup.findUnique({ where: { id: g.id } });
    if (existing && existing.documentId !== documentId) fail('BAD_REFERENCE', '参与组属于其他文档');
    await tx.recordGroup.upsert({ where: { id: g.id }, create: { id: g.id, documentId, nodeIdInEditor: g.nodeId, calendarEnabled: automatic, recordsEnabled: automatic }, update: { nodeIdInEditor: g.nodeId,calendarEnabled:automatic,recordsEnabled:automatic } });
  }
  await tx.documentTask.deleteMany({ where: { documentId } });
  for (const g of groups) if (g.tasks.length) await tx.documentTask.createMany({ data: g.tasks.map((taskId, position) => ({ documentId, taskId, groupId: g.id, position })) });
  await tx.recordGroup.deleteMany({ where: { documentId, id: { notIn: groups.map(g => g.id) } } });
  await tx.document.update({ where: { nodeId: documentId }, data: { content: json(content) } });
}
async function copyContent(tx: Tx, ownerId: string, source: EditorNode): Promise<EditorNode> {
  const content = structuredClone(source);
  const copies = new Map<string, string>();
  const copy = async (node: EditorNode): Promise<void> => {
    if (node.attrs?.nodeId) node.attrs.nodeId = randomUUID();
    if (node.type === 'recordGroup') node.attrs = { ...node.attrs, nodeId: randomUUID(), groupId: randomUUID() };
    if (node.type === 'taskList' && node.attrs) delete node.attrs.groupId;
    if (node.type === 'taskItem') {
      const task = node.attrs?.taskId ? await tx.task.findFirst({ where: { id: String(node.attrs.taskId), ownerId, deletedAt: null } }) : null;
      node.attrs = { ...node.attrs, ...(task?{checked:false}:{}) };
      delete node.attrs.taskId;
      if (task && node.content?.[0]?.type === 'paragraph') {
        const paragraph = node.content[0];
        if ((paragraph.content?.map(child => child.text ?? '').join('') ?? '') !== task.title) paragraph.content = task.title ? [{ type: 'text', text: task.title }] : [];
      }
    }
    if (node.type === 'taskReference') {
      const originalId = String(node.attrs?.taskId);
      let taskId = copies.get(originalId);
      if (!taskId) {
        const original = await tx.task.findFirst({ where: { id: originalId, ownerId, deletedAt: null }, include: { tags: { include: { tag: true } } } });
        if (!original) return;
        const task = await tx.task.create({ data: { ownerId, title: original.title, estimatedMinutes: original.estimatedMinutes, estimatedRaw: original.estimatedRaw } });
        taskId = task.id;
        copies.set(originalId, taskId);
        for (const tag of original.tags) await tx.taskTag.create({ data: { taskId, tagId: tag.tagId } });
      }
      node.attrs = { nodeId: randomUUID(), taskId };
    }
    if (node.content) {
      const children: EditorNode[] = [];
      for (const child of node.content) {
        if (child.type === 'taskReference' && !await tx.task.findFirst({ where: { id: String(child.attrs?.taskId), ownerId, deletedAt: null } })) continue;
        await copy(child);
        children.push(child);
      }
      node.content = children;
    }
  };
  await copy(content);
  return content;
}
export async function createNodeIn(tx: Tx, ownerId: string, input: { kind: string; parentId?: string | null; title?: string }) {
  if(input.kind==='document'&&!input.parentId){const folder=await tx.node.findFirst({where:{ownerId,kind:'folder',parentId:null,title:'文档',deletedAt:null}});if(!folder)fail('NO_FOLDER','请先创建或选择文件夹');input={...input,parentId:folder.id};}
  if (input.parentId && (await ownedNode(tx, ownerId, input.parentId)).kind !== 'folder') fail('NOT_FOLDER','只能在文件夹内创建内容');
  const folder = input.parentId ? await tx.folderSetting.findUnique({ where: { nodeId: input.parentId } }) : null;
  const title=input.title?.trim();
  const node = await tx.node.create({ data: { ownerId, kind: input.kind, parentId: input.parentId, title: title || (input.kind === 'folder' ? '新文件夹' : defaultDocumentName(null,today((await tx.user.findUniqueOrThrow({where:{id:ownerId}})).timezone),folder)), position: Date.now() } });
  if (input.kind === 'folder') await tx.folderSetting.create({ data: { nodeId: node.id } });
  else {
    await tx.document.create({ data: { nodeId: node.id, content: json(emptyContent()) } });
    await syncPlanMembership(tx,ownerId,node.id);
  }
  return node;
}
export const createNode = (ownerId: string, input: Parameters<typeof createNodeIn>[2]) => transact(ownerId, tx => createNodeIn(tx, ownerId, input));
export const getDocument=(ownerId:string,id:string)=>getDocumentIn(db,ownerId,id);
export async function getDocumentIn(tx:Tx,ownerId: string, id: string) {
  await ownedNode(tx, ownerId, id);
  const doc = await tx.document.findUniqueOrThrow({ where: { nodeId: id }, include: { groups: true, references: { include: { task: { include: taskInclude } } } } });
  const plan=await tx.dailyPlanIndex.findFirst({where:{ownerId,documentId:id}});const { references, ...rest } = doc; return { ...rest,calendarDefault:!!plan,recordsDefault:!!plan,groups:rest.groups.map(group=>({...group,calendarEnabled:!!plan,recordsEnabled:!!plan})), planDate:plan?.recordDate??null, habitIssues:await planHabitIssues(tx,ownerId,id), tasks: await Promise.all(references.filter(r => !r.task.deletedAt).map(r => toDTO(tx, r.task))) };
}
export async function saveDocument(ownerId: string, id: string, content: unknown, expectedVersion: number, clientMutationId?: string, deletedTaskIds:string[]=[]) {
  return transact(ownerId, async tx => {
    await ownedNode(tx, ownerId, id); const clean = validateContent(content);if(clean.attrs)delete clean.attrs.planDeletedTaskIds;
    const plan = await tx.dailyPlanIndex.findFirst({where:{ownerId,documentId:id}});
    if(!plan&&deletedTaskIds.length)fail('NOT_DAILY_PLAN','普通文档不能删除事项');
    if (!plan) {
      let hasGroup = false; const scan = (n:EditorNode) => {if(n.type==='recordGroup'||n.type==='taskReference')hasGroup=true;n.content?.forEach(scan);};scan(clean);
      if(hasGroup)fail('NOT_DAILY_PLAN','普通文档仅支持正文，不能插入计划框');
    }
    const contentHash = createHash('sha256').update(JSON.stringify(deletedTaskIds.length?{content,deletedTaskIds}:content)).digest('hex');
    if (clientMutationId) {
      const prior = await tx.documentMutation.findUnique({ where: { documentId_clientMutationId: { documentId: id, clientMutationId } } });
      if (prior) {
        if (prior.contentHash !== contentHash) fail('IDEMPOTENCY_MISMATCH', '相同保存标识不能提交不同内容');
        return {...await getDocumentIn(tx,ownerId,id),version:prior.version};
      }
    }
    const changed = await tx.document.updateMany({ where: { nodeId: id, version: expectedVersion }, data: { version: { increment: 1 } } });
    if (!changed.count) fail('VERSION_CONFLICT', '文档已在另一窗口修改。草稿已保留，请重新载入后处理。', 409);
    const previousIds=new Set((await tx.documentTask.findMany({where:{documentId:id},select:{taskId:true}})).map(r=>r.taskId));
    const previousHabitRefs=await tx.documentTask.findMany({where:{documentId:id,task:{habitId:{not:null}}},select:{taskId:true}});
    await syncReferences(tx, ownerId, id, clean);
    const currentRefs=new Set((await tx.documentTask.findMany({where:{documentId:id},select:{taskId:true}})).map(ref=>ref.taskId));
    if(plan){
      const converted=new Set<string>();const scanConverted=(n:EditorNode)=>{if(n.type==='taskList'&&Array.isArray(n.attrs?.convertedTaskIds))for(const id of n.attrs.convertedTaskIds)converted.add(String(id));n.content?.forEach(scanConverted);};scanConverted(clean);
      const removed = previousHabitRefs.filter(ref=>!currentRefs.has(ref.taskId)&&!converted.has(ref.taskId)).map(ref=>ref.taskId);
      await syncTaskDeletionHistory(tx,ownerId,id,previousIds,currentRefs,deletedTaskIds,removed);
      await tx.task.updateMany({where:{ownerId,dailyDocumentId:id,id:{notIn:[...currentRefs]}},data:{dailyDocumentId:null}});
      await tx.task.updateMany({where:{ownerId,id:{in:[...currentRefs]},dailyDocumentId:null,recordDate:plan.recordDate},data:{dailyDocumentId:id}});
    }
    const contextKey=`document-habit-exclusions:${id}`;
    const priorExclusions=await tx.viewPreference.findUnique({where:{ownerId_contextKey:{ownerId,contextKey}}});
    const excluded=new Set(((priorExclusions?.settings as {taskIds?:string[]}|undefined)?.taskIds??[]));
    for(const ref of previousHabitRefs)if(!currentRefs.has(ref.taskId))excluded.add(ref.taskId);
    for(const taskId of currentRefs)excluded.delete(taskId);
    if(excluded.size||priorExclusions)await tx.viewPreference.upsert({where:{ownerId_contextKey:{ownerId,contextKey}},create:{ownerId,contextKey,settings:{taskIds:[...excluded]}},update:{settings:{taskIds:[...excluded]}}});
    if (clientMutationId) await tx.documentMutation.create({ data: { documentId: id, ownerId, clientMutationId, version: expectedVersion + 1, contentHash } });
    return getDocumentIn(tx,ownerId,id);
  });
}
export async function moveNode(ownerId: string, id: string, patch: { title?: string; parentId?: string | null; position?: number; planDate?: string }) {
  return transact(ownerId, async tx => { const moving=await ownedNode(tx, ownerId, id);if(moving.kind==='document'&&patch.parentId===null)fail('NO_FOLDER','文档必须放入文件夹');
    if(patch.parentId&&(await ownedNode(tx,ownerId,patch.parentId)).kind!=='folder')fail('NOT_FOLDER','只能移动到文件夹');let p = patch.parentId; while (p) { if (p === id) fail('CYCLE', '不能移动到自身或子级'); const ancestor = await ownedNode(tx, ownerId, p); p = ancestor.parentId; }
    const {planDate,...nodePatch}=patch;
    if(planDate!==undefined)fail('FIXED_PLAN_DATE','每日计划日期固定，请通过 Today 日历打开或创建其他日期的计划');
    if(nodePatch.title!==undefined){
      const plan=await tx.dailyPlanIndex.findFirst({where:{ownerId,documentId:id}});
      if(plan)fail('FIXED_PLAN_TITLE','每日计划按日期命名，不支持修改说明');
      const title=nodePatch.title.trim();
      if(!title)fail('BAD_TITLE','名称不能为空');
      if(title.length>500)fail('BAD_TITLE','标题不能超过 500 字');
      nodePatch.title=title;
    }
    const updated=await tx.node.update({where:{id},data:nodePatch});if(patch.parentId!==undefined)await syncPlanMembership(tx,ownerId,id);return updated;
  });
}
export async function trashNode(ownerId: string, id: string, restore = false) {
  return transact(ownerId, async tx => { const node = await ownedNode(tx, ownerId, id, true);
    if (restore && node.parentId && !(await activeNodeIds(tx, ownerId)).has(node.parentId)) fail('PARENT_IN_TRASH', '请先恢复上级文件夹');
    const updated=await tx.node.update({where:{id},data:{deletedAt:restore?null:new Date()}});if(restore)await syncPlanMembership(tx,ownerId,id);return updated;
  });
}
export async function duplicateDocument(ownerId: string, id: string) {
  return transact(ownerId, async tx => { const node = await ownedNode(tx, ownerId, id); const doc = await tx.document.findUniqueOrThrow({ where: { nodeId: id } });
    const copy = await createNodeIn(tx, ownerId, { kind: 'document', parentId: node.parentId, title: `${node.title.slice(0,496)}（副本）` });
    const source=structuredClone(doc.content) as unknown as EditorNode;
    const makeBody=async(n:EditorNode):Promise<void>=>{
      if(n.type==='recordGroup'){
        const items:EditorNode[]=[];for(const ref of n.content??[]){const task=await tx.task.findFirst({where:{id:String(ref.attrs?.taskId),ownerId}});items.push({type:'taskItem',attrs:{checked:task?.completed===true},content:[{type:'paragraph',content:[{type:'text',text:task?.title||`[待修复引用 ${String(ref.attrs?.taskId)}]`}]}]});}
        n.type='taskList';delete n.attrs;n.content=items.length?items:[{type:'taskItem',attrs:{checked:false},content:[{type:'paragraph'}]}];
      }
      for(const child of n.content??[])await makeBody(child);
    };await makeBody(source);
    const content = await copyContent(tx, ownerId, source);
    const copied = withoutMarkdownSource(content);
    await tx.document.update({ where: { nodeId: copy.id }, data: { content: json(copied), calendarDefault: doc.calendarDefault, recordsDefault: doc.recordsDefault,calendarBase:doc.calendarDefault,recordsBase:doc.recordsDefault, includeHabits: false } });
    await syncReferences(tx, ownerId, copy.id, copied);await syncPlanMembership(tx,ownerId,copy.id); return copy;
  });
}
