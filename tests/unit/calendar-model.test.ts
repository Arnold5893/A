import { expect,it } from 'vitest';
import { monthWeeks,previewCount,tasksByDate,taskTime } from '../../apps/desktop/src/renderer/features/views/calendar-model';
it('月历按完整周覆盖跨月、闰年及跨年边界',()=>{
 const leap=monthWeeks('2028-02-10');expect(leap.flat()).toContain('2028-02-29');expect(leap.every(week=>week.length===7)).toBe(true);
 expect(monthWeeks('2026-12-03').flat().at(-1)).toBe('2027-01-02');
 const six=monthWeeks('2026-08-01');expect(six).toHaveLength(6);expect(six[0][0]).toBe('2026-07-26');
});
it('事项按开始时间排序，无具体时间集中排列，不改变身份和原数组',()=>{
 const tasks=[{id:'c',recordDate:'2026-12-03',scheduledStart:null},{id:'b',recordDate:'2026-12-03',scheduledStart:'2026-12-03T03:00:00Z'},{id:'a',recordDate:'2026-12-03',scheduledStart:'2026-12-03T01:00:00Z'},{id:'d',recordDate:null,scheduledStart:null}];
 const grouped=tasksByDate(tasks);expect(grouped.get('2026-12-03')?.map(task=>task.id)).toEqual(['a','b','c']);expect(grouped.get('2026-12-03')?.[2]).toBe(tasks[0]);expect(tasks[0].id).toBe('c');
});
it('根据实际可用高度预留剩余数量行，紧凑模式最多五条',()=>{
 expect(previewCount(130,10)).toBe(3);expect(previewCount(190,10)).toBe(5);expect(previewCount(132,4)).toBe(4);expect(previewCount(12,8)).toBe(0);
});
it('清单显示时区内时间及跨日结束信息',()=>{
 expect(taskTime({recordDate:'2026-12-03',scheduledStart:'2026-12-03T15:00:00Z',scheduledEnd:'2026-12-04T01:00:00Z'},'Asia/Shanghai')).toBe('23:00–12/4 09:00');
 expect(taskTime({recordDate:'2026-12-03',scheduledStart:null,scheduledEnd:null},'Asia/Shanghai')).toBe('');
});
