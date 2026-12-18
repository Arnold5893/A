import { z } from 'zod';
import { db, transact } from '../db/index.js';
import { activeNodeIds, fail, json, ownedNode } from '../services/common.js';
import { initialize, ensureDaily, ensureHabitsIn, suppressOccurrence, documentSettings, repairPlanHabit } from '../services/daily.js';
import { createNode, duplicateDocument, getDocument, moveNode, saveDocument, trashNode } from '../services/documents.js';
import { createTask, updateTask, deleteTask, changeTime, manualDuration, manualTime, referenceTask, undoTaskMutation, restoreTask } from '../services/tasks.js';
import { queryTasks, ownedTask, toDTO, recordTask } from '../services/scope.js';
import { share, comments, addComment, changeComment } from '../services/sharing.js';
import { importDocument } from '../services/import-document.js';
import { analytics } from '../services/analytics.js';
import { ensureReports, markReportRead } from '../services/reports.js';
import { listTimeSlots, listWeekSlots, upsertTimeSlot, bulkTimeSlots, deleteTimeSlot } from '../services/track.js';
import { convertGroup } from '../services/convert-group.js';
import { createField, updateField } from '../services/fields.js';
import { permanentlyDeleteNode, permanentlyDeleteTask, listTrashedTasks } from '../services/trash.js';
import { ensureHabitMaintenance } from '../services/habit-maintenance.js';
import { readConnectionTree } from '../services/connections.js';
import { repairPlanCompatibility } from '../services/plan-compatibility.js';
import { resolveToday } from '../services/today.js';
import { recordDate, type EditorNode } from '../../../../packages/contracts/index.js';
import {publisherState,bindPublisher,publish,published,publishedRecords,activateSpace,unbindSpace} from '../services/publisher.js';
const uuid = z.string().uuid();
const listQuery = z.object({ fullReflection:z.enum(['true','false']).transform(v=>v==='true').optional(),start: recordDate.optional(), end: recordDate.optional(), cursor: uuid.optional(), limit: z.coerce.number().int().min(1).max(200).default(50), q: z.string().max(500).optional(), completion:z.enum(['completed','pending']).optional(), sort:z.string().max(100).optional(), direction:z.enum(['asc','desc']).optional(), hideHabits: z.enum(['true','false']).transform(v=>v==='true').optional() });
export type Context = {ownerId:string;params:Record<string,string>;query:Record<string,string|undefined>;body:unknown};
export type Handler=(c:Context)=>Promise<unknown>;
export type Register=(method:'GET'|'POST'|'PUT'|'PATCH'|'DELETE',path:string,handler:Handler,envelope?:boolean)=>unknown;
export function registerBusinessRoutes(route:Register){
  route('GET','/cloud/bootstrap',async({ownerId})=>{const user=await db.user.findUniqueOrThrow({where:{id:ownerId},select:{id:true,name:true,email:true,timezone:true}});const grants=await db.shareGrant.findMany({where:{viewerId:ownerId,revokedAt:null}});const owners=await db.user.findMany({where:{id:{in:grants.map(g=>g.ownerId)}},select:{id:true,name:true}});return {user,sharedWithMe:owners.map(u=>({ownerId:u.id,name:u.name}))};});
  route('GET','/publisher',({ownerId})=>publisherState(ownerId));
  route('POST','/publisher/bind',({ownerId,body})=>bindPublisher(ownerId,body));
  route('PUT','/publisher/snapshot',({ownerId,body})=>publish(ownerId,body));
  route('POST','/publisher/spaces/:workspaceId/activate',({ownerId,params})=>activateSpace(ownerId,params.workspaceId));
  route('DELETE','/publisher/spaces/:workspaceId',({ownerId,params})=>unbindSpace(ownerId,params.workspaceId));
  route('GET', '/bootstrap', async ({ownerId}) => {
    const settings = await initialize(ownerId); await repairPlanCompatibility(ownerId); const user = await db.user.findUniqueOrThrow({ where: { id: ownerId }, select: { id: true, name: true, email: true, timezone: true } });
    const [nodes, habits, fields, grants] = await Promise.all([
      db.node.findMany({ where: { ownerId }, include: { folder: true, document: { select: { reportPending: true } } }, orderBy: { position: 'asc' } }),
      db.habitDefinition.findMany({ where: { ownerId, deletedAt: null }, orderBy: [{ position: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }] }),
      db.customField.findMany({ where: { ownerId, archivedAt: null } }), db.shareGrant.findMany({ where: { viewerId: ownerId, revokedAt: null } })
    ]);
    const owners = await db.user.findMany({ where: { id: { in: grants.map(g=>g.ownerId) } }, select: { id: true, name: true } });
    const maintenance=await db.viewPreference.findUnique({where:{ownerId_contextKey:{ownerId,contextKey:'habit-maintenance'}}});const hiddenId=(maintenance?.settings as {documentId?:string}|undefined)?.documentId;
    const planDates=new Map((await db.dailyPlanIndex.findMany({where:{ownerId},select:{documentId:true,recordDate:true}})).map(index=>[index.documentId,index.recordDate]));
    const connections=new Map((await readConnectionTree(ownerId)).map(node=>[node.id,node.connections]));
    return { user, settings, nodes:nodes.filter(n=>n.id!==hiddenId).map(({document,...node})=>({...node,reportPending:document?.reportPending??false,planDate:planDates.get(node.id)??null,connections:connections.get(node.id)})), habits, fields, sharedWithMe: owners.map(u=>({ownerId:u.id,name:u.name})) };
  });
  route('GET','/tree', async ({ownerId,query}) => { const active = await activeNodeIds(db,ownerId); return db.node.findMany({ where: { ownerId, parentId: query.parentId ?? null, id: { in: [...active] } }, include: { folder: true }, orderBy: { position: 'asc' }, take: 200 }); });
  route('POST','/nodes', ({ownerId,body}) => createNode(ownerId,z.object({kind:z.enum(['folder','document']),parentId:uuid.nullable().optional(),title:z.string().max(500).optional()}).strict().parse(body)));
  route('PATCH','/nodes/:id',({ownerId,params,body})=>moveNode(ownerId,uuid.parse(params.id),z.object({title:z.string().max(500).optional(),parentId:uuid.nullable().optional(),position:z.number().finite().optional(),planDate:recordDate.optional()}).strict().parse(body)));
  route('DELETE','/nodes/:id',({ownerId,params})=>trashNode(ownerId,uuid.parse(params.id)));
  route('POST','/nodes/:id/restore',({ownerId,params})=>trashNode(ownerId,uuid.parse(params.id),true));
  route('POST','/nodes/:id/permanently-delete',({ownerId,params,body})=>{z.object({confirm:z.literal(true)}).strict().parse(body);return permanentlyDeleteNode(ownerId,uuid.parse(params.id));});
  route('GET','/trash/tasks',({ownerId,query})=>listTrashedTasks(ownerId,{q:query.q,limit:query.limit?Number(query.limit):undefined}));
  route('DELETE','/trash/tasks/:id',({ownerId,params})=>permanentlyDeleteTask(ownerId,uuid.parse(params.id)));
  route('POST','/habits/maintenance-document',({ownerId})=>ensureHabitMaintenance(ownerId));
  route('GET','/documents/:id/preview',async ({ownerId,params})=>{const node=await ownedNode(db,ownerId,params.id);const doc=await getDocument(ownerId,params.id);const names=new Map(doc.tasks.map(t=>[t.id,t.title]));const lines:string[]=[];const visit=(n:EditorNode)=>{if(n.type==='text')lines.push(n.text??'');if(n.type==='taskReference')lines.push('☐ '+(names.get(String(n.attrs?.taskId))??''));n.content?.forEach(visit);};visit(doc.content as unknown as EditorNode);return {text:lines.join('\n').slice(0,700),planDate:doc.planDate,createdAt:node.createdAt};});
  route('GET','/documents/:id',async ({ownerId,params})=>{ await transact(ownerId,tx=>ensureHabitsIn(tx,ownerId,uuid.parse(params.id))); return getDocument(ownerId,params.id); });
  route('PUT','/documents/:id/content',({ownerId,params,body})=>{ const input=z.object({content:z.unknown(),schemaVersion:z.literal(1),expectedVersion:z.number().int().positive(),clientMutationId:uuid,deletedTaskIds:z.array(uuid).max(500).optional()}).strict().parse(body);return saveDocument(ownerId,uuid.parse(params.id),input.content,input.expectedVersion,input.clientMutationId,input.deletedTaskIds); });
  route('PATCH','/documents/:id/settings',({ownerId,params,body})=>documentSettings(ownerId,uuid.parse(params.id),z.object({defaultGroupId:uuid.optional(),includeHabits:z.boolean().optional()}).strict().parse(body)));
  route('POST','/documents/:id/duplicate',({ownerId,params})=>duplicateDocument(ownerId,uuid.parse(params.id)));
  route('POST','/documents/:id/reference-task',({ownerId,params,body})=>referenceTask(ownerId,uuid.parse(params.id),z.object({taskId:uuid,groupId:uuid,expectedDocumentVersion:z.number().int()}).strict().parse(body)));
  route('POST','/documents/:id/convert-group',({ownerId,params,body})=>{const input=z.object({index:z.number().int().nonnegative(),path:z.array(z.number().int().nonnegative()).min(1).max(40).optional(),expectedVersion:z.number().int(),mode:z.enum(['record','plain'])}).strict().parse(body);return convertGroup(ownerId,uuid.parse(params.id),input.index,input.expectedVersion,input.mode,input.path);});
  route('PATCH','/folders/:id/settings',async ({ownerId,params,body})=>{ await ownedNode(db,ownerId,params.id);const input=z.object({prefixMode:z.enum(['none','date','custom','date-custom']).optional(),prefixText:z.string().max(200).optional(),view:z.enum(['gallery','list']).optional()}).strict().parse(body);return db.folderSetting.update({where:{nodeId:params.id},data:input}); });
  route('POST','/today/resolve',({ownerId,body})=>{const input=z.object({date:recordDate,create:z.boolean().optional(),createIfDeleted:z.boolean().optional()}).strict().parse(body);return resolveToday(ownerId,input.date,input.create??input.createIfDeleted);});
  route('POST','/daily-plans/ensure',({ownerId,body})=>{const input=z.object({date:recordDate,folderId:uuid.optional()}).strict().parse(body);return ensureDaily(ownerId,input.date,input.folderId);});
  route('POST','/documents/:id/habits/ensure',async ({ownerId,params})=>{await transact(ownerId,tx=>ensureHabitsIn(tx,ownerId,params.id,true));return getDocument(ownerId,params.id);});
  route('POST','/documents/:id/habits/:taskId/repair',({ownerId,params,body})=>{z.object({confirm:z.literal(true)}).strict().parse(body);return repairPlanHabit(ownerId,uuid.parse(params.id),uuid.parse(params.taskId));});
  route('GET','/habits',({ownerId})=>db.habitDefinition.findMany({where:{ownerId,deletedAt:null},orderBy:[{position:'asc'},{createdAt:'asc'},{id:'asc'}]}));
  route('GET','/habit-occurrences',async({ownerId})=>{const items=await db.habitOccurrence.findMany({where:{ownerId,suppressed:true},orderBy:{recordDate:'desc'},take:200});const habits=await db.habitDefinition.findMany({where:{ownerId}});return items.map(i=>({...i,title:habits.find(h=>h.id===i.habitId)?.title??'习惯'}));});
  const habitInput=z.object({title:z.string().min(1).max(500),kind:z.enum(['check','duration']),targetMinutes:z.number().positive().nullable(),enabled:z.boolean(),activeFrom:recordDate,activeUntil:recordDate.nullable().optional(),daysOfWeek:z.array(z.number().int().min(0).max(6)).min(1).max(7).optional(),tags:z.array(z.string().max(100)).optional()});
  route('POST','/habits',async ({ownerId,body})=>{const last=await db.habitDefinition.findFirst({where:{ownerId,deletedAt:null},orderBy:{position:'desc'},select:{position:true}});return db.habitDefinition.create({data:{...habitInput.parse(body),ownerId,position:(last?.position??-1)+1}});});
  route('PATCH','/habits/:id',async ({ownerId,params,body})=>{
    const input=habitInput.partial().extend({deleted:z.boolean().optional(),purge:z.boolean().optional()}).strict().parse(body);
    const {deleted,purge,...patch}=input;
    return transact(ownerId,async tx=>{
      const habit=await tx.habitDefinition.findFirst({where:{id:params.id,ownerId,deletedAt:null}});
      if(!habit)fail('NOT_FOUND','习惯不存在',404);
      if(deleted){
        await tx.habitDefinition.update({where:{id:habit.id},data:{deletedAt:new Date()}});
        if(purge){
          // purge：把该习惯产生的打卡记录一并移入回收站（软删除），保留可恢复性
          const occurrences=await tx.habitOccurrence.findMany({where:{ownerId,habitId:habit.id},select:{taskId:true}});
          const taskIds=occurrences.map(o=>o.taskId).filter((id):id is string => !!id);
          if(taskIds.length)await tx.task.updateMany({where:{ownerId,id:{in:taskIds},deletedAt:null},data:{deletedAt:new Date()}});
          await tx.habitOccurrence.deleteMany({where:{ownerId,habitId:habit.id}});
        }
      } else if(Object.keys(patch).length){
        await tx.habitDefinition.update({where:{id:habit.id},data:patch});
      }
      return {saved:true};
    });
  });
  route('POST','/habits/reorder',({ownerId,body})=>{const {order}=z.object({order:z.array(uuid).min(1).max(500)}).strict().parse(body);return transact(ownerId,async tx=>{const owned=await tx.habitDefinition.findMany({where:{ownerId,deletedAt:null},select:{id:true}});const ids=new Set(owned.map(h=>h.id));if(order.some(id=>!ids.has(id)))fail('NOT_FOUND','习惯不存在',404);const now=new Date();await Promise.all(order.map((id,i)=>tx.habitDefinition.update({where:{id},data:{position:i,updatedAt:now}})));return {saved:true};});});
  route('POST','/habit-occurrences/:id/suppress',({ownerId,params})=>suppressOccurrence(ownerId,params.id));
  route('POST','/habit-occurrences/:id/restore',({ownerId,params})=>suppressOccurrence(ownerId,params.id,true));
  route('GET','/tasks/:id',async ({ownerId,params})=>toDTO(db,await ownedTask(db,ownerId,params.id)));
  route('GET','/tasks',({ownerId,query})=>db.task.findMany({where:{ownerId,deletedAt:null,...(query.q?{title:{contains:z.string().max(500).parse(query.q),mode:'insensitive' as const}}:{})},select:{id:true,title:true,recordDate:true},orderBy:{updatedAt:'desc'},take:50}));
  route('POST','/tasks',({ownerId,body})=>createTask(ownerId,body));
  route('PATCH','/tasks/:id',({ownerId,params,body})=>updateTask(ownerId,uuid.parse(params.id),body));
  route('POST','/tasks/:id/restore',({ownerId,params})=>restoreTask(ownerId,uuid.parse(params.id)));
  route('POST','/task-mutations/:id/undo',({ownerId,params})=>undoTaskMutation(ownerId,uuid.parse(params.id)));
  route('DELETE','/tasks/:id',({ownerId,params})=>deleteTask(ownerId,uuid.parse(params.id)));
  route('POST','/tasks/:id/time-entries',({ownerId,params,body})=>changeTime(ownerId,params.id,body));
  route('PATCH','/tasks/:id/time-entries/:entryId',({ownerId,params,body})=>changeTime(ownerId,params.id,body,params.entryId));
  route('DELETE','/tasks/:id/time-entries/:entryId',({ownerId,params})=>changeTime(ownerId,params.id,{},params.entryId,true));
  route('PUT','/tasks/:id/manual-duration',({ownerId,params,body})=>manualDuration(ownerId,params.id,z.object({value:z.string().max(200)}).parse(body).value));
  route('PUT','/tasks/:id/time',({ownerId,params,body})=>manualTime(ownerId,uuid.parse(params.id),body));
  route('GET','/calendar',({ownerId,query})=>queryTasks(ownerId,'calendar',listQuery.parse(query)),false);
  route('GET','/records',({ownerId,query})=>queryTasks(ownerId,'records',listQuery.parse(query)),false);
  route('GET','/tags',({ownerId})=>db.tag.findMany({where:{ownerId},orderBy:{name:'asc'}}));
  route('POST','/tags',({ownerId,body})=>{const {name}=z.object({name:z.string().min(1).max(100)}).parse(body);return db.tag.upsert({where:{ownerId_name:{ownerId,name}},create:{ownerId,name},update:{}});});
  route('PATCH','/tags/:id',async ({ownerId,params,body})=>{const {name,deleted}=z.object({name:z.string().min(1).max(100).optional(),deleted:z.boolean().optional()}).strict().parse(body);if(!await db.tag.findFirst({where:{id:params.id,ownerId}}))fail('NOT_FOUND','标签不存在',404);return deleted?db.tag.delete({where:{id:params.id}}):db.tag.update({where:{id:params.id},data:{name}});});
  route('GET','/record-fields',({ownerId})=>db.customField.findMany({where:{ownerId,archivedAt:null}}));
  route('GET','/record-fields/archived',({ownerId})=>db.customField.findMany({where:{ownerId,archivedAt:{not:null}},orderBy:{archivedAt:'desc'}}));
  route('POST','/record-fields',({ownerId,body})=>createField(ownerId,body));
  route('PATCH','/record-fields/:id',({ownerId,params,body})=>updateField(ownerId,params.id,body));
  route('GET','/view-preferences/:contextKey',({ownerId,params})=>db.viewPreference.findUnique({where:{ownerId_contextKey:{ownerId,contextKey:params.contextKey}}}));
  route('PUT','/view-preferences/:contextKey',({ownerId,params,body})=>{const settings=z.record(z.string(),z.json()).parse(body);const save=(tx:typeof db|import('../db/index.js').Tx)=>tx.viewPreference.upsert({where:{ownerId_contextKey:{ownerId,contextKey:params.contextKey}},create:{ownerId,contextKey:params.contextKey,settings:json(settings)},update:{settings:json(settings),version:{increment:1}}});return params.contextKey==='today-content'?transact(ownerId,save):save(db);});
  route('GET','/shares',async ({ownerId})=>{const grants=await db.shareGrant.findMany({where:{ownerId,revokedAt:null}});const users=await db.user.findMany({where:{id:{in:grants.map(g=>g.viewerId)}},select:{id:true,name:true,email:true}});return grants.map(g=>({...g,user:users.find(u=>u.id===g.viewerId)}));});
  route('POST','/shares',({ownerId,body})=>share(ownerId,z.object({email:z.email()}).parse(body).email));
  route('DELETE','/shares/:id',async ({ownerId,params})=>{await db.shareGrant.updateMany({where:{id:params.id,ownerId},data:{revokedAt:new Date()}});return {revoked:true};});
  route('GET','/shared/:ownerId/records',async({ownerId,params,query})=>(await publishedRecords(params.ownerId,ownerId,listQuery.parse(query)))??queryTasks(params.ownerId,'records',listQuery.parse(query),ownerId),false);
  route('GET','/shared/:ownerId/fields',async({ownerId,params})=>{const projection=await published(params.ownerId,ownerId);if(projection)return projection.fields;return db.customField.findMany({where:{ownerId:params.ownerId,archivedAt:null},select:{id:true,name:true,type:true,options:true}});});
  route('GET','/shared/:ownerId/tasks/:id',async ({ownerId,params})=>{const projection=await published(params.ownerId,ownerId);if(projection){const task=projection.tasks.find(t=>t.id===params.id);if(!task)fail('NOT_FOUND','事项已移出共享',404);return task;}const t=await recordTask(db,ownerId,params.id);if(t.ownerId!==params.ownerId)fail('FORBIDDEN','无权访问',403);return toDTO(db,t,true);});
  route('GET','/record-tasks/:id/comments',({ownerId,params,query})=>comments(ownerId,params.id,query.cursor,query.sharedOwnerId),false);
  route('POST','/record-tasks/:id/comments',({ownerId,params,body})=>addComment(ownerId,params.id,body));
  route('PATCH','/comments/:id',({ownerId,params,body})=>changeComment(ownerId,params.id,z.object({body:z.string()}).parse(body).body));
  route('DELETE','/comments/:id',({ownerId,params})=>changeComment(ownerId,params.id));
  route('GET','/analytics',({ownerId,query})=>{const input=z.object({scope:z.literal('records').optional(),start:recordDate,end:recordDate}).parse(query);return analytics(ownerId,input.start,input.end);});
  route('PATCH','/settings',async ({ownerId,body})=>{const {timezone,dailyPlanFolderId,name}=z.object({timezone:z.string().refine(v=>{try{new Intl.DateTimeFormat('en',{timeZone:v});return true;}catch{return false;}},'时区不合法').optional(),dailyPlanFolderId:uuid.nullable().optional(),name:z.string().trim().min(1,'显示名不能为空').max(24,'显示名最多 24 个字').optional()}).strict().parse(body);if(dailyPlanFolderId)await ownedNode(db,ownerId,dailyPlanFolderId);if(timezone)await db.user.update({where:{id:ownerId},data:{timezone}});if(name)await db.user.update({where:{id:ownerId},data:{name}});return db.userSetting.update({where:{ownerId},data:{dailyPlanFolderId}});});
  route('POST','/imports/documents',({ownerId,body})=>importDocument(ownerId,body));
  route('GET','/imports/receipts/:id',({ownerId,params})=>db.importReceipt.findUnique({where:{ownerId_clientImportId:{ownerId,clientImportId:uuid.parse(params.id)}}}));
  route('GET','/export',async ({ownerId})=>({schemaVersion:1,exportedAt:new Date().toISOString(),nodes:await db.node.findMany({where:{ownerId},include:{document:true,folder:true}}),tasks:await db.task.findMany({where:{ownerId},include:{entries:true,tags:{include:{tag:true}}}}),tags:await db.tag.findMany({where:{ownerId}}),fields:await db.customField.findMany({where:{ownerId}}),habits:await db.habitDefinition.findMany({where:{ownerId}})}));
  route('POST','/reports/ensure',({ownerId})=>ensureReports(ownerId));
  route('POST','/documents/:id/read',({ownerId,params})=>markReportRead(ownerId,uuid.parse(params.id)));
  route('GET','/time-slots',({ownerId,query})=>listTimeSlots(ownerId,z.object({date:recordDate}).strict().parse(query).date));
  route('GET','/time-slots/week',({ownerId,query})=>{const input=z.object({start:recordDate,end:recordDate}).strict().parse(query);return listWeekSlots(ownerId,input.start,input.end);});
  route('PUT','/time-slots',({ownerId,body})=>upsertTimeSlot(ownerId,z.object({
    date:recordDate,hour:z.number().int().min(0).max(23),kind:z.enum(['normal','sleep','untracked','plan']),
    note:z.string().max(10000).optional(),planTaskId:uuid.nullable().optional(),
    tasks:z.array(z.object({taskId:uuid,type:z.enum(['work','done'])})).max(50).optional()
  }).strict().parse(body)));
  route('POST','/time-slots/bulk',({ownerId,body})=>bulkTimeSlots(ownerId,z.object({
    date:recordDate,hours:z.array(z.number().int().min(0).max(23)).min(1).max(24),kind:z.enum(['normal','sleep','untracked'])
  }).strict().parse(body)));
  route('DELETE','/time-slots/:id',({ownerId,params})=>deleteTimeSlot(ownerId,uuid.parse(params.id)));
}
