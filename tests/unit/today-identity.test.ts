import {it,expect} from 'vitest';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {LocalWorkspace} from '../../apps/desktop/src/main/local/workspace.js';
import type {DocumentDTO,TaskDTO,TreeNode} from '../../packages/contracts/index.js';

it('每日计划按日期命名且不可改名，普通文档仍可自由命名',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'a-plan-identity-'));const w=new LocalWorkspace(dir);
 try{
  await w.open();const date='2026-12-22';const plan=(await w.request('resolveToday',{date,create:true}) as {data:{documentId:string}}).data;
  await expect(w.request('updateNode',{id:plan.documentId,title:'读书与总结'})).rejects.toThrow('每日计划');
  await expect(w.request('updateNode',{id:plan.documentId,planDate:'2026-12-23'})).rejects.toThrow('日期');
  expect((await w.client.node.findUniqueOrThrow({where:{id:plan.documentId}})).title).toBe(date);
  const doc=(await w.request('document',{id:plan.documentId}) as {data:DocumentDTO}).data;expect(doc.planDate).toBe(date);
  const ordinary=(await w.request('createNode',{kind:'document',title:'普通文档'}) as {data:TreeNode}).data;
  expect((await w.request('updateNode',{id:ordinary.id,title:'2026-12-23'}) as {data:TreeNode}).data.title).toBe('2026-12-23');
  const folder=await w.client.userSetting.findUniqueOrThrow({where:{ownerId:w.ownerId}});await w.client.folderSetting.update({where:{nodeId:folder.dailyPlanFolderId!},data:{prefixMode:'custom',prefixText:'每日总结'}});
  const next=(await w.request('resolveToday',{date:'2026-12-24',create:true}) as {data:{documentId:string}}).data;
  expect((await w.client.node.findUniqueOrThrow({where:{id:next.documentId}})).title).toBe('2026-12-24 · 每日总结');
 }finally{await w.close();await rm(dir,{recursive:true,force:true});}
},30000);

it('同日软删除和永久删除后重建复用习惯身份、完成状态、计时和评论，已删除习惯不复活',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'a-plan-recreate-'));const w=new LocalWorkspace(dir);
 try{
  await w.open();const date='2026-12-22';const original=(await w.request('resolveToday',{date,create:true}) as {data:{documentId:string}}).data;
  const doc=(await w.request('document',{id:original.documentId}) as {data:DocumentDTO}).data;const habits=doc.tasks.filter(t=>t.habitId);expect(habits.length).toBeGreaterThan(1);
  let kept=habits[0];kept=(await w.request('updateTask',{id:kept.id,expectedVersion:kept.version,completed:true}) as {data:TaskDTO}).data;
  await w.request('addTime',{id:kept.id,durationSeconds:1800,note:'保留计时'});
  await w.request('comment',{id:kept.id,body:'保留评论',clientMutationId:crypto.randomUUID()});
  const removed=habits[1];await w.request('deleteTask',{id:removed.id});
  await w.request('deleteNode',{id:original.documentId});
  const replacement=(await w.request('resolveToday',{date,create:true}) as {data:{documentId:string}}).data;expect(replacement.documentId).not.toBe(original.documentId);
  let next=(await w.request('document',{id:replacement.documentId}) as {data:DocumentDTO}).data;
  expect(next.tasks.map(t=>t.id)).toContain(kept.id);expect(next.tasks.map(t=>t.id)).not.toContain(removed.id);
  let fact=(await w.request('task',{id:kept.id}) as {data:TaskDTO}).data;expect(fact.dailyDocumentId).toBe(replacement.documentId);expect(fact.completed).toBe(true);expect(fact.actualSeconds).toBe(1800);
  expect((await w.request('comments',{id:kept.id}) as {data:{body:string}[]}).data.some(c=>c.body==='保留评论')).toBe(true);
  await w.request('deleteNode',{id:replacement.documentId});await w.request('permanentlyDeleteNode',{id:replacement.documentId,confirm:true});
  const third=(await w.request('resolveToday',{date,create:true}) as {data:{documentId:string}}).data;next=(await w.request('document',{id:third.documentId}) as {data:DocumentDTO}).data;
  expect(next.tasks.map(t=>t.id)).toContain(kept.id);expect(next.tasks.map(t=>t.id)).not.toContain(removed.id);fact=(await w.request('task',{id:kept.id}) as {data:TaskDTO}).data;expect(fact.actualSeconds).toBe(1800);
 }finally{await w.close();await rm(dir,{recursive:true,force:true});}
},30000);
