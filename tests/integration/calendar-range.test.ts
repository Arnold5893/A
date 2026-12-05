import {beforeAll,afterAll,expect,it} from 'vitest';
import {randomUUID} from 'node:crypto';
let ownerId:string;
const database=async()=>(await import('../../apps/api/src/db/index.js')).db;
beforeAll(async()=>{const url=process.env.TEST_DATABASE_URL??'postgresql://daylight:daylight_local@localhost:5432/daylight_test';if(!new URL(url).pathname.endsWith('_test'))throw Error('Only test databases are allowed');process.env.DATABASE_URL=url;const db=await database();ownerId=randomUUID();await db.user.create({data:{id:ownerId,name:'跨日范围验收',email:`${ownerId}@example.com`,timezone:'Asia/Shanghai'}});});
afterAll(async()=>{await (await database()).$disconnect();});
it('日历以用户时区纳入跨日相交项，首尾相接不纳入，总记录仍按记录日期筛选',async()=>{
  const db=await database(),{queryTasks}=await import('../../apps/api/src/services/scope.js');
  const overnight=await db.task.create({data:{ownerId,title:'跨日事项',recordDate:'2026-12-03',scheduledStart:new Date('2026-12-03T15:58:00Z'),scheduledEnd:new Date('2026-12-03T16:03:00Z'),directCalendar:true,directRecords:true}});
  const before=await db.task.create({data:{ownerId,title:'零点前结束',recordDate:'2026-12-03',scheduledStart:new Date('2026-12-03T15:00:00Z'),scheduledEnd:new Date('2026-12-03T16:00:00Z'),directCalendar:true}});
  const after=await db.task.create({data:{ownerId,title:'下一天开始',recordDate:'2026-12-05',scheduledStart:new Date('2026-12-04T16:00:00Z'),scheduledEnd:new Date('2026-12-04T16:03:00Z'),directCalendar:true}});
  await db.task.create({data:{ownerId,title:'未连接日历',recordDate:'2026-12-03',scheduledStart:overnight.scheduledStart,scheduledEnd:overnight.scheduledEnd,directRecords:true}});
  const calendar=await queryTasks(ownerId,'calendar',{start:'2026-12-04',end:'2026-12-04'});
  expect(calendar.data.map(task=>task.id)).toEqual([overnight.id]);expect(calendar.data.map(task=>task.id)).not.toContain(before.id);expect(calendar.data.map(task=>task.id)).not.toContain(after.id);
  expect((await queryTasks(ownerId,'records',{start:'2026-12-04',end:'2026-12-04'})).data).toHaveLength(0);
});
it('带分钟时间一次创建，非法端点回滚，不留下无时间的半成品事项',async()=>{
  const {initialize}=await import('../../apps/api/src/services/daily.js');await initialize(ownerId);
  const {createTask}=await import('../../apps/api/src/services/tasks.js'),db=await database();
  const created=await createTask(ownerId,{title:'一分钟新增',recordDate:'2026-12-04',directCalendar:true,scheduledStart:'2026-12-04T12:06:00.000Z',scheduledEnd:'2026-12-04T12:07:00.000Z'});
  expect(created.recordDate).toBe('2026-12-04');expect(created.scheduledEnd).toBe('2026-12-04T12:07:00.000Z');
  await expect(createTask(ownerId,{title:'非法时间不残留',recordDate:'2026-12-04',directCalendar:true,scheduledStart:'2026-12-04T12:06:00.000Z',scheduledEnd:'2026-12-04T12:05:00.000Z'})).rejects.toThrow('结束时间应晚于开始时间');
  expect(await db.task.count({where:{ownerId,title:'非法时间不残留'}})).toBe(0);
});
