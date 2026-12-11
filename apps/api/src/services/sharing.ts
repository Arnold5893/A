import { z } from 'zod';
import { db, transact } from '../db/index.js';
import { fail } from './common.js';
import { recordTask } from './scope.js';
import {publishedTask} from './publisher.js';
async function readable(viewerId:string,taskId:string,wantedOwner?:string){const item=await publishedTask(viewerId,taskId,wantedOwner);if(item)return item;const task=await recordTask(db,viewerId,taskId);if(wantedOwner&&task.ownerId!==wantedOwner)fail('FORBIDDEN','无权访问该空间',403);return task;}
export async function share(ownerId: string, email: string) {
  const user = await db.user.findUnique({ where: { email: email.trim().toLowerCase() } });
  if (!user) fail('USER_NOT_REGISTERED', '该邮箱尚未注册，请对方先注册'); if (user.id === ownerId) fail('SELF_SHARE', '无需共享给自己');
  if(!user.emailVerified)fail('EMAIL_NOT_VERIFIED','请对方先使用邮箱验证码验证邮箱');
  return db.shareGrant.upsert({ where: { ownerId_viewerId: { ownerId, viewerId: user.id } }, create: { ownerId, viewerId: user.id }, update: { revokedAt: null } });
}
export async function comments(viewerId: string, taskId: string, cursor?: string,sharedOwnerId?:string) {
  const task=await readable(viewerId,taskId,sharedOwnerId);
  if(cursor&&!await db.comment.findFirst({where:{id:cursor,taskId,ownerId:task.ownerId}}))fail('BAD_CURSOR','评论分页位置不属于当前事项');
  const items = await db.comment.findMany({ where: { taskId,ownerId:task.ownerId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: 31, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) });
  const more = items.length > 30; if (more) items.pop();
  const users = await db.user.findMany({ where: { id: { in: [...new Set(items.map(c => c.authorId))] } }, select: { id: true, name: true } });
  return { data: items.map(c => ({ ...c, body: c.deletedAt ? '已删除' : c.body, authorName: users.find(u => u.id === c.authorId)?.name ?? '用户' })), meta: { nextCursor: more ? items.at(-1)?.id : null } };
}
export async function addComment(viewerId: string, taskId: string, raw: unknown) {
  const {sharedOwnerId,...input} = z.object({sharedOwnerId:z.string().optional(), body: z.string().trim().min(1).max(10000), rootId: z.string().uuid().nullable().optional(), replyToId: z.string().uuid().nullable().optional(), clientMutationId: z.string().uuid() }).strict().parse(raw);
  return transact(viewerId, async tx => {
    const task = await readable(viewerId,taskId,sharedOwnerId);
    const prior = await tx.comment.findUnique({ where: { authorId_clientMutationId: { authorId: viewerId, clientMutationId: input.clientMutationId } } });
    if (prior) { if (prior.taskId !== taskId||prior.ownerId!==task.ownerId) fail('IDEMPOTENCY_MISMATCH', '评论请求标识已被使用'); return prior; }
    for (const id of [input.rootId, input.replyToId].filter(Boolean)) { const comment = await tx.comment.findFirst({ where: { id: id!, taskId, ownerId: task.ownerId } }); if (!comment) fail('BAD_REPLY', '回复必须属于同一事项'); if (id === input.rootId && comment.rootId) fail('BAD_REPLY', '回复只支持一级'); if (id === input.replyToId && (comment.rootId ?? comment.id) !== input.rootId) fail('BAD_REPLY', '回复必须属于同一评论线程'); }
    return tx.comment.create({ data: { ...input, ownerId: task.ownerId, taskId, authorId: viewerId } });
  });
}
export async function changeComment(viewerId: string, id: string, body?: string) {
  return transact(viewerId, async tx => { const c = await tx.comment.findUnique({ where: { id } }); if (!c) fail('NOT_FOUND', '评论不存在', 404); await readable(viewerId,c.taskId,c.ownerId);
    if (body !== undefined && c.authorId !== viewerId) fail('FORBIDDEN', '只能编辑自己的评论', 403);
    if (body === undefined && c.authorId !== viewerId && c.ownerId !== viewerId) fail('FORBIDDEN', '不能删除该评论', 403);
    return tx.comment.update({ where: { id }, data: body === undefined ? { deletedAt: new Date(), body: '' } : { body: z.string().trim().min(1).max(10000).parse(body) } });
  });
}
