import {beforeAll,afterAll,it,expect} from 'vitest';
import {randomUUID} from 'node:crypto';
import {taskPatch} from '../../packages/contracts/index.js';
import {DOCUMENT_MAX_BYTES} from '../../packages/contracts/images.js';
let ownerId:string;
beforeAll(async()=>{const url=process.env.TEST_DATABASE_URL??'postgresql://daylight:daylight_local@localhost:5432/daylight_test';if(!new URL(url).pathname.endsWith('_test'))throw Error('Only test databases');process.env.DATABASE_URL=url;const {db}=await import('../../apps/api/src/db/index.js');ownerId=randomUUID();await db.user.create({data:{id:ownerId,name:'图文说明验收',email:`${ownerId}@example.com`}});});
afterAll(async()=>{await(await import('../../apps/api/src/db/index.js')).db.$disconnect();});
it('图文说明完整保存，列表只返回预览，显式导出仍返回完整说明',async()=>{
 const {createTask,updateTask}=await import('../../apps/api/src/services/tasks.js');const {queryTasks,ownedTask,toDTO}=await import('../../apps/api/src/services/scope.js');const {db}=await import('../../apps/api/src/db/index.js');const task=await createTask(ownerId,{title:'图文说明事项',directRecords:true,directCalendar:true});const reflection='说明文字\n\n![截图](data:image/png;base64,'+'A'.repeat(160000)+')';const updated=await updateTask(ownerId,task.id,{expectedVersion:task.version,reflection});expect(updated.reflection).toBe(reflection);expect(updated.reflectionComplete).toBe(true);
 for(const target of ['calendar','records'] as const){const row=(await queryTasks(ownerId,target,{})).data.find(t=>t.id===task.id)!;expect(row.reflectionComplete).toBe(false);expect(row.reflection!.length).toBeLessThan(2000);expect(row.reflection).not.toContain('data:image/');}
 expect((await queryTasks(ownerId,'records',{fullReflection:true})).data.find(t=>t.id===task.id)?.reflection).toBe(reflection);expect((await toDTO(db,await ownedTask(db,ownerId,task.id))).reflection).toBe(reflection);await updateTask(ownerId,task.id,{expectedVersion:updated.version,completed:true});expect((await toDTO(db,await ownedTask(db,ownerId,task.id))).reflection).toBe(reflection);
});
it('说明大小限制与文档一致，不能突破请求和图片容量边界',()=>{expect(taskPatch.safeParse({expectedVersion:1,reflection:'x'.repeat(DOCUMENT_MAX_BYTES+1)}).success).toBe(false);});
