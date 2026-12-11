import type {Tx} from '../db/index.js';
import type {HabitIssueDTO} from '../../../../packages/contracts/index.js';
import {activeNodeIds} from './common.js';

/** Report semantic linkage problems without resurrecting deleted or rescheduled habits. */
export async function planHabitIssues(tx:Tx,ownerId:string,documentId:string):Promise<HabitIssueDTO[]>{
 const plan=await tx.dailyPlanIndex.findFirst({where:{ownerId,documentId}});
 const doc=await tx.document.findUnique({where:{nodeId:documentId},select:{includeHabits:true}});
 if(!plan||!doc?.includeHabits)return [];
 const date=plan.recordDate,weekday=new Date(`${date}T12:00:00Z`).getUTCDay();
 const habits=(await tx.habitDefinition.findMany({where:{ownerId,enabled:true,deletedAt:null,activeFrom:{lte:date},OR:[{activeUntil:null},{activeUntil:{gte:date}}]}})).filter(h=>(h.daysOfWeek as number[]).includes(weekday));
 if(!habits.length)return [];
 const occurrences=await tx.habitOccurrence.findMany({where:{ownerId,recordDate:date,habitId:{in:habits.map(h=>h.id)}}});
 const tasks=await tx.task.findMany({where:{ownerId,id:{in:occurrences.flatMap(o=>o.taskId?[o.taskId]:[])}}});
 const preference=await tx.viewPreference.findUnique({where:{ownerId_contextKey:{ownerId,contextKey:`document-habit-exclusions:${documentId}`}}});
 const excluded=new Set((preference?.settings as {taskIds?:string[]}|undefined)?.taskIds??[]);
 const active=await activeNodeIds(tx,ownerId),references=new Set((await tx.documentTask.findMany({where:{documentId},select:{taskId:true}})).map(r=>r.taskId));
 const targetPlans=await tx.dailyPlanIndex.findMany({where:{ownerId,documentId:{in:tasks.flatMap(t=>t.dailyDocumentId?[t.dailyDocumentId]:[])}}});
 const issues:HabitIssueDTO[]=[];
 for(const habit of habits){
  const occurrence=occurrences.find(o=>o.habitId===habit.id);if(!occurrence||occurrence.suppressed||occurrence.taskId&&excluded.has(occurrence.taskId))continue;
  const task=tasks.find(t=>t.id===occurrence.taskId);if(task?.deletedAt)continue;
  const base={habitId:habit.id,title:habit.title,taskId:task?.id??null,date,executionDate:task?.recordDate??null};
  if(!task){issues.push({...base,kind:'missing',canRepair:false});continue;}
  if(task.recordDate===null){issues.push({...base,kind:'moved',canRepair:false});continue;}
  if(task.recordDate!==date){
   const target=targetPlans.find(p=>p.documentId===task.dailyDocumentId);
   const moved=!!task.dailyDocumentId&&active.has(task.dailyDocumentId)&&target?.recordDate===task.recordDate;
   issues.push({...base,kind:moved?'moved':'orphaned',canRepair:!moved});
  }else if(!references.has(task.id)||task.dailyDocumentId!==documentId)issues.push({...base,kind:'unlinked',canRepair:true});
 }
 return issues;
}
