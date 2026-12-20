import { transact } from '../db/index.js';
import { activeNodeIds, fail, ownedNode, walk } from './common.js';
import { syncReferences } from './documents.js';
import type { EditorNode } from '../../../../packages/contracts/index.js';
import { withoutMarkdownSource } from '../../../../packages/editor/project.js';

/** 回收站里的记录：删除记录只做软删，文件层面看不到它，必须单独列出来。 */
export interface TrashedTask { id: string; title: string; recordDate: string | null; deletedAt: string; documentTitle: string | null; documentInTrash: boolean }

export async function listTrashedTasks(ownerId: string, input: { q?: string; limit?: number } = {}): Promise<TrashedTask[]> {
  return transact(ownerId, async tx => {
    const q = input.q?.trim();
    const tasks = await tx.task.findMany({
      where: { ownerId, deletedAt: { not: null }, ...(q ? { title: { contains: q } } : {}) },
      orderBy: { deletedAt: 'desc' },
      take: Math.min(500, Math.max(1, input.limit ?? 200)),
      select: { id: true, title: true, recordDate: true, deletedAt: true, dailyDocumentId: true }
    });
    const documentIds = [...new Set(tasks.map(task => task.dailyDocumentId).filter((id): id is string => !!id))];
    const nodes = documentIds.length ? await tx.node.findMany({ where: { id: { in: documentIds } }, select: { id: true, title: true, deletedAt: true } }) : [];
    const byId = new Map(nodes.map(node => [node.id, node]));
    return tasks.map(task => {
      const document = task.dailyDocumentId ? byId.get(task.dailyDocumentId) : undefined;
      return { id: task.id, title: task.title || '未命名记录', recordDate: task.recordDate, deletedAt: task.deletedAt!.toISOString(), documentTitle: document?.title ?? null, documentInTrash: !!document?.deletedAt };
    });
  });
}

/**
 * 永久删除一条记录。
 *
 * 记录被文档内容引用，直接删 Task 会留下悬空引用（SQLite 上是 RESTRICT 外键），
 * 因此先摘除引用再连同用时、评论、撤销历史一起清掉。
 */
export async function permanentlyDeleteTask(ownerId: string, id: string) {
  return transact(ownerId, async tx => {
    const task = await tx.task.findFirst({ where: { id, ownerId } });
    if (!task) fail('NOT_FOUND', '事项不存在', 404);
    if (!task.deletedAt) fail('NOT_IN_TRASH', '只能永久删除回收站中的内容');
    const links = await tx.documentTask.findMany({ where: { taskId: id }, select: { documentId: true } });
    for (const link of links) {
      const doc = await tx.document.findUnique({ where: { nodeId: link.documentId }, select: { content: true } });
      if (!doc) continue;
      const content = structuredClone(doc.content) as unknown as EditorNode;
      walk(content, node => { if (node.type === 'taskReference' && String(node.attrs?.taskId) === id) node.type = '__removed'; });
      const strip = (node: EditorNode) => { if (node.content) node.content = node.content.filter(child => child.type !== '__removed'); node.content?.forEach(strip); };
      strip(content);
      await syncReferences(tx, ownerId, link.documentId, withoutMarkdownSource(content));
      await tx.document.update({ where: { nodeId: link.documentId }, data: { version: { increment: 1 } } });
    }
    await tx.documentTask.deleteMany({ where: { taskId: id } });
    await tx.comment.deleteMany({ where: { ownerId, taskId: id } });
    await tx.habitOccurrence.deleteMany({ where: { ownerId, taskId: id } });
    await tx.taskMutation.deleteMany({ where: { ownerId, taskId: id } });
    await tx.timeEntry.deleteMany({ where: { ownerId, taskId: id } });
    await tx.task.delete({ where: { id } });
    return { id };
  });
}

export async function permanentlyDeleteNode(ownerId: string, id: string) {
  return transact(ownerId, async tx => {
    await ownedNode(tx, ownerId, id, true);
    const active = await activeNodeIds(tx, ownerId);
    if (active.has(id)) fail('NOT_IN_TRASH', '只能永久删除回收站中的内容');
    const nodes = await tx.node.findMany({ where: { ownerId }, select: { id: true, parentId: true } });
    const ids: string[] = [];
    const collect = (parent: string) => { ids.push(parent); for (const node of nodes) if (node.parentId === parent) collect(node.id); };
    collect(id);
    // Remove only these document sources. Shared tasks and their time entries are retained.
    await tx.documentMutation.deleteMany({ where: { ownerId, documentId: { in: ids } } });
    await tx.importReceipt.deleteMany({ where: { ownerId, documentId: { in: ids } } });
    const plans = await tx.dailyPlanIndex.findMany({ where: { ownerId, documentId: { in: ids } } });
    for (const plan of plans) { const contextKey = `daily-deleted:${plan.recordDate}`; await tx.viewPreference.upsert({ where: { ownerId_contextKey: { ownerId, contextKey } }, create: { ownerId, contextKey, settings: { deleted: true } }, update: { settings: { deleted: true } } }); }
    await tx.dailyPlanIndex.deleteMany({ where: { ownerId, documentId: { in: ids } } });
    await tx.task.updateMany({ where: { ownerId, dailyDocumentId: { in: ids } }, data: { dailyDocumentId: null } });
    await tx.task.updateMany({ where: { ownerId, linkedDocumentId: { in: ids } }, data: { linkedDocumentId: null } });
    await tx.userSetting.updateMany({ where: { ownerId, dailyPlanFolderId: { in: ids } }, data: { dailyPlanFolderId: null } });
    for (const nodeId of ids.reverse()) await tx.node.delete({ where: { id: nodeId } });
    return { deletedIds: ids };
  });
}
