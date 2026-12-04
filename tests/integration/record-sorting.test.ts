import {beforeAll,afterAll,it,expect} from 'vitest';
import {randomUUID} from 'node:crypto';
import type { Prisma } from '../../apps/api/src/db/index.js';
let ownerId:string;
const database=async()=>(await import('../../apps/api/src/db/index.js')).db;
beforeAll(async()=>{const url=process.env.TEST_DATABASE_URL??'postgresql://daylight:daylight_local@localhost:5432/daylight_test';if(!new URL(url).pathname.endsWith('_test'))throw Error('Only test databases are allowed');process.env.DATABASE_URL=url;const db=await database();ownerId=randomUUID();await db.user.create({data:{id:ownerId,name:'排序验收',email:`${ownerId}@example.com`}});});
afterAll(async()=>{await (await database()).$disconnect();});
async function seed(patches:Prisma.TaskUncheckedCreateInput[]){const db=await database(),prefix=randomUUID();const tasks=[];for(const patch of patches)tasks.push(await db.task.create({data:{title:String(tasks.length),...patch,ownerId,directRecords:true,reflection:prefix}}));return {prefix,tasks};}
async function sorted(q:string,sort:string,direction:'asc'|'desc',limit=100,cursor?:string){const {queryTasks}=await import('../../apps/api/src/services/scope.js');return queryTasks(ownerId,'records',{q,sort,direction,limit,cursor});}
it.each(['asc','desc'] as const)('日期、数字、复选框正确排序且空值在后：%s',async direction=>{
 const {prefix,tasks}=await seed([{ownerId,recordDate:'2026-12-01',progressPercent:0,completed:false},{ownerId,recordDate:null,progressPercent:null,completed:null},{ownerId,recordDate:'2026-12-03',progressPercent:90,completed:true}]);
 const expected=direction==='asc'?[tasks[0].id,tasks[2].id,tasks[1].id]:[tasks[2].id,tasks[0].id,tasks[1].id];
 for(const key of ['recordDate','progressPercent','completed'])expect((await sorted(prefix,key,direction)).data.map(task=>task.id)).toEqual(expected);
});
it('文本在分页前按自然顺序排序，同值用稳定ID顺序，不在前端重排当前页',async()=>{
 const {prefix,tasks}=await seed(['文件10','文件2','阿','中','文件2'].map(title=>({ownerId,title})));
 const full=await sorted(prefix,'title','asc');const pages=[];let cursor:string|undefined;do{const page=await sorted(prefix,'title','asc',2,cursor);pages.push(...page.data);cursor=page.meta.nextCursor??undefined;}while(cursor);
 expect(pages.map(task=>task.id)).toEqual(full.data.map(task=>task.id));expect(new Set(pages.map(task=>task.id)).size).toBe(tasks.length);expect(full.data.filter(task=>task.title.startsWith('文件')).map(task=>task.title)).toEqual(['文件2','文件2','文件10']);
});
it('时长区分空白、零值、有效合计和未解析文字',async()=>{
 const {prefix,tasks}=await seed([{ownerId,estimatedMinutes:0},{ownerId,estimatedMinutes:30},{ownerId,estimatedRaw:'待定'},{ownerId}]);const db=await database();
 await db.timeEntry.createMany({data:[{ownerId,taskId:tasks[0].id,durationSeconds:0},{ownerId,taskId:tasks[1].id,durationSeconds:1800},{ownerId,taskId:tasks[2].id,rawText:'约半天'}]});
 for(const key of ['estimatedMinutes','actualSeconds']){expect((await sorted(prefix,key,'asc')).data.map(task=>task.id)).toEqual(tasks.map(task=>task.id));expect((await sorted(prefix,key,'desc')).data.map(task=>task.id)).toEqual([tasks[1].id,tasks[0].id,tasks[2].id,tasks[3].id]);}
});
it('自定义数字、单选、多选与引用按类型和名称排序，引用不按UUID',async()=>{
 const db=await database();const number=await db.customField.create({data:{ownerId,name:'数量',type:'number'}}),select=await db.customField.create({data:{ownerId,name:'优先级',type:'select',options:['紧急','普通']}}),multi=await db.customField.create({data:{ownerId,name:'多选',type:'multi',options:['紧急','普通']}}),relation=await db.customField.create({data:{ownerId,name:'引用',type:'relation'}});
 const z=await db.node.create({data:{ownerId,kind:'document',title:'文档10'}}),a=await db.node.create({data:{ownerId,kind:'document',title:'文档2'}});
 const {prefix,tasks}=await seed([{ownerId,customValues:{[number.id]:10,[select.id]:'普通',[multi.id]:['普通'],[relation.id]:z.id}},{ownerId,customValues:{[number.id]:2,[select.id]:'紧急',[multi.id]:['紧急'],[relation.id]:a.id}},{ownerId}]);
 for(const field of [number,select,multi,relation])expect((await sorted(prefix,field.id,'asc')).data.map(task=>task.id)).toEqual([tasks[1].id,tasks[0].id,tasks[2].id]);
 await db.customField.update({where:{id:number.id},data:{archivedAt:new Date()}});await expect(sorted(prefix,number.id,'asc')).rejects.toThrow('排序属性不存在');
});
