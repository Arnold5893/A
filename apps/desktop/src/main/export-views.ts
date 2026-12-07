import type { BootstrapDTO, EditorNode, TaskDTO } from '../../../../packages/contracts/index.js';
import * as transport from './transport.js';
const text=(value:unknown):EditorNode=>({type:'paragraph',content:String(value??'')?[{type:'text',text:String(value)}]:[]});
function table(rows:unknown[][]):EditorNode{return {type:'table',content:rows.map((row,i)=>({type:'tableRow',content:row.map(value=>({type:i===0?'tableHeader':'tableCell',content:[text(value)]}))}))};}
export async function expandExportViews(content:EditorNode):Promise<EditorNode>{
 const snapshots=new Map<string,TaskDTO[]>();
 let bootstrap:BootstrapDTO|undefined;
 const boot=async()=>bootstrap??=(await transport.request('bootstrap') as {data:BootstrapDTO}).data;
 const tasks=async(operation:'calendar'|'records')=>{
  if(snapshots.has(operation))return snapshots.get(operation)!;
  const rows:TaskDTO[]=[];let cursor:string|undefined;
  do{const response=await transport.request(operation,{limit:200,cursor,fullReflection:true}) as {data:TaskDTO[];meta:{nextCursor:string|null}};rows.push(...response.data);cursor=response.meta.nextCursor??undefined;}while(cursor);
  snapshots.set(operation,rows);return rows;
 };
 const expand=async(node:EditorNode):Promise<EditorNode>=>{
  if(node.type==='calendarView'||node.type==='recordView'){
   const rows=await tasks(node.type==='calendarView'?'calendar':'records');
   return table([['日期','事项','完成','计划分钟','实际分钟','进度','标签','反思','安排开始','安排结束'],...rows.map(t=>[t.recordDate,t.title,t.completed?'✓':'',t.estimatedRaw??t.estimatedMinutes,t.hasRecordedTime?t.actualSeconds/60:'',t.progressPercent,t.tags.map(t=>t.name).join(', '),t.reflection,t.scheduledStart,t.scheduledEnd])]);
  }
  if(node.type==='documentCollection'){
   const data=await boot();const byId=new Map(data.nodes.map(n=>[n.id,n]));
   const active=(id:string)=>{const seen=new Set<string>();let item=byId.get(id);while(item){if(item.deletedAt||seen.has(item.id))return false;seen.add(item.id);item=item.parentId?byId.get(item.parentId):undefined;}return true;};
   return table([['文档名称'],...data.nodes.filter(n=>n.parentId===node.attrs?.parentId&&active(n.id)).map(n=>[n.title])]);
  }
  if(node.type==='habitDefinitionReference'){
   const habit=(await boot()).habits.find(h=>h.id===node.attrs?.habitId);
   return text(habit?habit.title+' · '+(habit.enabled?'启用':'停用')+' · '+(habit.kind==='duration'?habit.targetMinutes+' 分钟':'完成打卡'):'已删除的习惯定义');
  }
  return {...node,...(node.content?{content:await Promise.all(node.content.map(expand))}:{})};
 };
 return expand(content);
}
