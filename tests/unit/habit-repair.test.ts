import {it,expect} from 'vitest';import {mkdtemp,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {LocalWorkspace} from '../../apps/desktop/src/main/local/workspace.js';import {today,shiftDay} from '../../packages/date/index.js';import type {DocumentDTO,TaskDTO} from '../../packages/contracts/index.js';
async function fixture(){const dir=await mkdtemp(join(tmpdir(),'a-habit-repair-')),w=new LocalWorkspace(dir);await w.open();const date=today('Asia/Shanghai'),moved=shiftDay(date,-4);const original=(await w.request('resolveToday',{date,create:true}) as {data:{documentId:string}}).data;const doc=(await w.request('document',{id:original.documentId}) as {data:DocumentDTO}).data;const task=doc.tasks.find(t=>t.habitId)!;await w.client.habitDefinition.updateMany({where:{ownerId:w.ownerId,id:{not:task.habitId!}},data:{deletedAt:new Date()}});return {w,dir,date,moved,original,task,close:async()=>{await w.close();await rm(dir,{recursive:true,force:true});}};}
it('异常习惯连接可解释，确认后复用原身份并保留普通事项、完成状态、用时和评论',async()=>{
 const f=await fixture();const {w,date,moved,original,task}=f;
 try{
  await w.request('updateTask',{id:task.id,expectedVersion:task.version,completed:true});await w.request('addTime',{id:task.id,durationSeconds:1200,note:'保留'});await w.request('comment',{id:task.id,body:'原评论',clientMutationId:crypto.randomUUID()});
  await w.client.dailyPlanIndex.update({where:{ownerId_recordDate:{ownerId:w.ownerId,recordDate:date}},data:{recordDate:moved}});await w.client.task.update({where:{id:task.id},data:{recordDate:moved}});await w.request('deleteNode',{id:original.documentId});
  const current=(await w.request('resolveToday',{date,create:true}) as {data:{documentId:string}}).data;
  let doc=(await w.request('document',{id:current.documentId}) as {data:DocumentDTO}).data;expect(doc.habitIssues).toEqual([expect.objectContaining({taskId:task.id,kind:'orphaned',canRepair:true,executionDate:moved})]);
  const regular=(await w.request('createTask',{title:'11',documentId:current.documentId,groupId:doc.groups[0].id,expectedDocumentVersion:doc.version}) as {data:TaskDTO}).data;
  await expect(w.request('repairHabit',{id:current.documentId,taskId:task.id,confirm:false})).rejects.toThrow();
  await w.request('repairHabit',{id:current.documentId,taskId:task.id,confirm:true});doc=(await w.request('document',{id:current.documentId}) as {data:DocumentDTO}).data;
  expect(doc.habitIssues).toEqual([]);expect(doc.tasks.map(t=>t.id)).toEqual(expect.arrayContaining([regular.id,task.id]));const repaired=doc.tasks.find(t=>t.id===task.id)!;expect(repaired.completed).toBe(true);expect(repaired.actualSeconds).toBe(1200);expect(repaired.dailyDocumentId).toBe(current.documentId);expect(repaired.recordDate).toBe(date);
  expect(await w.client.habitOccurrence.count({where:{ownerId:w.ownerId,habitId:task.habitId!,recordDate:date}})).toBe(1);expect((await w.request('comments',{id:task.id}) as {data:{body:string}[]}).data.some(c=>c.body==='原评论')).toBe(true);
  await expect(w.request('repairHabit',{id:current.documentId,taskId:task.id,confirm:true})).rejects.toThrow('已变化');
 }finally{await f.close();}
},30000);
it('正常改期只显示去向，不自动拉回；主动删除或跳过的习惯不再提示修复',async()=>{
 const f=await fixture();const {w,date,moved,original,task}=f;
 try{
  await w.request('updateTask',{id:task.id,expectedVersion:task.version,recordDate:moved});let doc=(await w.request('document',{id:original.documentId}) as {data:DocumentDTO}).data;expect(doc.habitIssues).toEqual([expect.objectContaining({kind:'moved',canRepair:false,executionDate:moved})]);await expect(w.request('repairHabit',{id:original.documentId,taskId:task.id,confirm:true})).rejects.toThrow('正常改期');
  await w.request('suppressHabit',{id:task.id});doc=(await w.request('document',{id:original.documentId}) as {data:DocumentDTO}).data;expect(doc.habitIssues).toEqual([]);await w.request('resolveToday',{date,create:true});expect((await w.request('document',{id:original.documentId}) as {data:DocumentDTO}).data.tasks.some(t=>t.id===task.id)).toBe(false);
 }finally{await f.close();}
},30000);
it('原事项缺失会提示但不伪造新记录，关闭显示习惯时不报异常',async()=>{
 const f=await fixture();const {w,original,task}=f;
 try{await w.client.habitOccurrence.updateMany({where:{ownerId:w.ownerId,taskId:task.id},data:{taskId:null}});const doc=(await w.request('document',{id:original.documentId}) as {data:DocumentDTO}).data;expect(doc.habitIssues).toEqual([expect.objectContaining({kind:'missing',canRepair:false})]);await w.request('documentSettings',{id:original.documentId,includeHabits:false});expect((await w.request('document',{id:original.documentId}) as {data:DocumentDTO}).data.habitIssues).toEqual([]);}finally{await f.close();}
},30000);
