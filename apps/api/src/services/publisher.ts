import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {db,transact} from '../db/index.js';
import {fail,json} from './common.js';
import {canReadRecords} from './scope.js';
import type {TaskDTO,FieldDTO} from '../../../../packages/contracts/index.js';
import {recordProperty,compareRecordValues,type SortValue} from '../../../../packages/records/sorting.js';
const nullableNumber=z.number().finite().nullable();
// progressPercent 已从产品移除；保留接受是为了让升级前的客户端仍能发布快照，读侧忽略该字段。
const task=z.object({id:z.uuid(),title:z.string().max(10000),recordDate:z.string().nullable(),scheduledStart:z.string().nullable(),scheduledEnd:z.string().nullable(),estimatedMinutes:nullableNumber,estimatedRaw:z.string().nullable(),completed:z.boolean().nullable(),progressPercent:nullableNumber.optional(),actualSeconds:z.number().finite(),hasRecordedTime:z.boolean(),unparsedTimeEntryCount:z.number().int(),timeEntryCount:z.number().int(),reflectionComplete:z.boolean().optional(),reflection:z.string().nullable(),tags:z.array(z.object({id:z.uuid(),name:z.string()})),habitId:z.string().nullable(),linkedDocumentLabel:z.string().nullable(),customValues:z.record(z.string(),z.json()),version:z.number().int(),originalDate:z.string().nullable().optional(),directCalendar:z.boolean().optional(),directRecords:z.boolean().optional(),entries:z.array(z.object({id:z.uuid(),durationSeconds:nullableNumber,rawText:z.string().nullable(),note:z.string(),startedAt:z.string().nullable(),endedAt:z.string().nullable()})).optional()}).strict();
const snapshot=z.object({workspaceId:z.uuid(),revision:z.number().int().min(0),tasks:z.array(task).max(25000),fields:z.array(z.object({id:z.uuid(),name:z.string(),type:z.string(),options:z.array(z.string())}).strict()).max(500)}).strict();
const newestFirst={updatedAt:'desc' as const};
export async function serverIdentity(){return (await db.serverIdentity.upsert({where:{id:'instance'},create:{id:'instance',value:randomUUID()},update:{}})).value;}
export async function publisherState(ownerId:string){
 const instance=await serverIdentity();
 const spaces=await db.publishedSpace.findMany({where:{ownerId},orderBy:newestFirst,select:{workspaceId:true,deviceId:true,generation:true,revision:true,active:true,updatedAt:true}});
 const publisher=spaces.find(space=>space.active)??null;
 // publisher 保留单空间字段，未升级的桌面端仍可读取；spaces 供多空间切换使用。
 return {instance,publisher,spaces,activeWorkspaceId:publisher?.workspaceId??null};
}
export async function bindPublisher(ownerId:string,raw:unknown){
 const input=z.object({workspaceId:z.uuid(),deviceId:z.uuid(),takeover:z.boolean().default(false),activate:z.boolean().default(true)}).strict().parse(raw);
 return transact(ownerId,async tx=>{
  const previous=await tx.publishedSpace.findUnique({where:{workspaceId:input.workspaceId}});
  // 空间标识是 128 位随机值，仍然校验归属，避免拿到他人标识后抢占绑定。
  if(previous&&previous.ownerId!==ownerId)fail('SPACE_OWNED','该共享空间属于另一个账号',409);
  if(previous&&previous.deviceId!==input.deviceId&&!input.takeover)fail('DEVICE_BOUND','另一个设备正在发布此空间，请明确接管后重试');
  const generation=randomUUID();
  if(input.activate)await tx.publishedSpace.updateMany({where:{ownerId,active:true},data:{active:false}});
  const row=await tx.publishedSpace.upsert({
   where:{workspaceId:input.workspaceId},
   create:{ownerId,workspaceId:input.workspaceId,deviceId:input.deviceId,generation,active:input.activate,snapshot:json({tasks:[],fields:[]})},
   update:{deviceId:input.deviceId,generation,revision:-1,active:input.activate},
  });
  return {instance:await serverIdentity(),generation:row.generation,active:row.active};
 });
}
// 把账号当前共享内容切换到已绑定的另一个空间；每个空间的快照都留在行内，切回来即恢复。
export async function activateSpace(ownerId:string,workspaceId:string){
 return transact(ownerId,async tx=>{
  const row=await tx.publishedSpace.findUnique({where:{workspaceId}});
  if(!row||row.ownerId!==ownerId)fail('NOT_FOUND','共享空间不存在或已解除绑定',404);
  await tx.publishedSpace.updateMany({where:{ownerId,active:true},data:{active:false}});
  const next=await tx.publishedSpace.update({where:{workspaceId},data:{active:true}});
  return {instance:await serverIdentity(),workspaceId,revision:next.revision};
 });
}
// 解除一个空间的绑定；若被解除的是当前共享内容，账号暂时没有共享快照，由用户明确选择另一个空间。
export async function unbindSpace(ownerId:string,workspaceId:string){
 return transact(ownerId,async tx=>{
  const row=await tx.publishedSpace.findUnique({where:{workspaceId}});
  if(!row||row.ownerId!==ownerId)return {instance:await serverIdentity(),removed:false as const};
  await tx.publishedSpace.delete({where:{workspaceId}});
  return {instance:await serverIdentity(),removed:true as const};
 });
}
export async function publish(ownerId:string,raw:unknown){
 const input=z.object({generation:z.uuid(),deviceId:z.uuid(),snapshot}).strict().parse(raw);
 return transact(ownerId,async tx=>{const state=await tx.publishedSpace.findUnique({where:{workspaceId:input.snapshot.workspaceId}});if(!state||state.ownerId!==ownerId||state.generation!==input.generation||state.deviceId!==input.deviceId)fail('PUBLISHER_CHANGED','共享发布绑定已变更，请核对设备和空间',409);
  if(!state.active)fail('SPACE_INACTIVE','该空间已不是账号当前的共享内容，请先在设置中切换回本空间',409);
  if(state.revision>input.snapshot.revision)fail('STALE_REVISION','服务器已有更新版本，已暂停覆盖',409);
  if(state.revision===input.snapshot.revision)return {revision:state.revision};
  await tx.publishedSpace.update({where:{workspaceId:input.snapshot.workspaceId},data:{snapshot:json(input.snapshot),revision:input.snapshot.revision}});return {revision:input.snapshot.revision};
 });
}
export async function published(ownerId:string,viewerId:string){await canReadRecords(db,viewerId,ownerId);const row=await db.publishedSpace.findFirst({where:{ownerId,active:true},orderBy:newestFirst});return row?row.snapshot as unknown as {tasks:TaskDTO[];fields:FieldDTO[]}:null;}
export async function publishedTask(viewerId:string,taskId:string,wantedOwner?:string){
 const own=await db.publishedSpace.findFirst({where:{ownerId:viewerId,active:true},orderBy:newestFirst});const grants=await db.shareGrant.findMany({where:{viewerId,revokedAt:null}});const candidates=await db.publishedSpace.findMany({where:{ownerId:{in:grants.map(g=>g.ownerId)},active:true}});
 const matches=[...(own?[own]:[]),...candidates].filter(row=>!wantedOwner||row.ownerId===wantedOwner).flatMap(row=>{const item=(row.snapshot as unknown as {tasks:TaskDTO[]}).tasks.find(t=>t.id===taskId);return item?[{ownerId:row.ownerId,task:item}]:[];});
 if(matches.length>1)fail('AMBIGUOUS_TASK','请指定评论所属共享空间');return matches[0]??null;
}
export async function publishedRecords(ownerId:string,viewerId:string,query:{start?:string;end?:string;completion?:'completed'|'pending';hideHabits?:boolean;q?:string;sort?:string;direction?:'asc'|'desc';cursor?:string;limit?:number;fullReflection?:boolean}){
 const data=await published(ownerId,viewerId);if(!data)return null;
 let tasks=data.tasks.filter(t=>(!query.start||(t.recordDate!==null&&t.recordDate>=query.start))&&(!query.end||(t.recordDate!==null&&t.recordDate<=query.end))&&(!query.completion||(query.completion==='completed'?t.completed===true:t.completed!==true))&&(!query.hideHabits||!t.habitId)&&(!query.q||[t.title,t.reflection,...t.tags.map(t=>t.name)].join(' ').toLocaleLowerCase().includes(query.q.toLocaleLowerCase())));
 const sort=query.sort??'recordDate',property=recordProperty(sort,data.fields);if(!property)fail('BAD_SORT','排序属性不存在');
 const value=(t:TaskDTO):SortValue=>sort==='tags'?{value:t.tags.map(t=>t.name)}:sort==='estimatedMinutes'?t.estimatedMinutes!==null?{value:t.estimatedMinutes}:{value:t.estimatedRaw,unparsed:!!t.estimatedRaw}:sort==='actualSeconds'?!t.hasRecordedTime?{value:null}:t.entries?.some(e=>e.durationSeconds!==null)?{value:t.actualSeconds}:{value:t.entries?.map(e=>e.rawText).filter(Boolean).join(', '),unparsed:true}:sort==='linkedDocumentLabel'?{value:t.linkedDocumentLabel}:Object.hasOwn(t,sort)?{value:t[sort as keyof TaskDTO] as SortValue['value']}:{value:t.customValues[sort] as SortValue['value']};
 tasks=tasks.sort((a,b)=>compareRecordValues(value(a),value(b),property,query.direction==='desc')||a.id.localeCompare(b.id));const totalCount=tasks.length,offset=query.cursor?tasks.findIndex(t=>t.id===query.cursor)+1:0,limit=query.limit??50;const rows=tasks.slice(offset,offset+limit).map(t=>!query.fullReflection&&t.reflection&&(t.reflection.includes('data:image/')||t.reflection.length>100000)?{...t,reflectionComplete:false,reflection:t.reflection.replace(/data:image\/[a-z]+;base64,[A-Za-z0-9+/=]+/g,'[图片]').slice(0,1000)}:t);
 const comments=new Map((await db.comment.groupBy({by:['taskId'],where:{ownerId,taskId:{in:rows.map(t=>t.id)},deletedAt:null},_count:{_all:true}})).map(row=>[row.taskId,row._count._all]));
 return {data:rows.map(t=>({...t,commentCount:comments.get(t.id)??0})),meta:{totalCount,nextCursor:offset+limit<tasks.length?rows.at(-1)?.id??null:null}};
}
