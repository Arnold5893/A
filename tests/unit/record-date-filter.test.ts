import {it,expect} from 'vitest';
import {recordDateRange,defaultRecordDateFilter,normalizeRecordFilter} from '../../packages/records/date-filter.js';
it('本周为周一至周日，跨年及周日边界正确，随当天更新',()=>{
 expect(recordDateRange(defaultRecordDateFilter,'2027-01-01')).toEqual({start:'2026-12-28',end:'2027-01-03'});
 expect(recordDateRange(defaultRecordDateFilter,'2027-01-03')).toEqual({start:'2026-12-28',end:'2027-01-03'});
 expect(recordDateRange(defaultRecordDateFilter,'2027-01-04')).toEqual({start:'2027-01-04',end:'2027-01-10'});
});
it('过去是滚动范围，包含今天，与本周不同',()=>{
 expect(recordDateRange({mode:'past',count:1,unit:'week'},'2026-12-07')).toEqual({start:'2026-11-30',end:'2026-12-07'});
 expect(recordDateRange({mode:'future',count:2,unit:'day'},'2026-12-31')).toEqual({start:'2026-12-31',end:'2027-01-02'});
});
it('月和年按日历计算，处理月底及闰年，全部时间无边界',()=>{
 expect(recordDateRange({mode:'past',count:1,unit:'month'},'2024-03-31')).toEqual({start:'2024-02-29',end:'2024-03-31'});
 expect(recordDateRange({mode:'current',count:1,unit:'year'},'2024-02-29')).toEqual({start:'2024-01-01',end:'2024-12-31'});
 expect(recordDateRange({mode:'all',count:1,unit:'week'},'2026-12-07')).toEqual({});
});

it('旧的叠加筛选迁移为全日期状态视图，未配置时默认本周',()=>{
 expect(normalizeRecordFilter({})).toEqual({dateFilter:defaultRecordDateFilter,completion:undefined});
 for(const completion of ['pending','completed'] as const){const result=normalizeRecordFilter({dateFilter:defaultRecordDateFilter,completion});expect(result.completion).toBe(completion);expect(recordDateRange(result.dateFilter,'2026-12-07')).toEqual({});}
});

it('自定义范围保持固定，关闭日期过滤时不留下旧边界',()=>{
 const filter={mode:'custom',unit:'week',count:1,start:'2026-12-01',end:'2026-12-07'} as const;
 expect(recordDateRange(filter,'2027-01-01')).toEqual({start:'2026-12-01',end:'2026-12-07'});
 expect(recordDateRange({...filter,mode:'all'},'2027-01-01')).toEqual({});
});
