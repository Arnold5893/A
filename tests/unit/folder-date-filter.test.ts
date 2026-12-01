import { describe, expect, it } from 'vitest';
import { relativeDateRange } from '../../apps/desktop/src/renderer/features/views/folder-date-filter';
describe('文件夹相对日期筛选', () => {
 it('过去两周随今天滚动，跨月跨年，不固定保存日期', () => {
  const filter = { direction: 'past', amount: 2, unit: 'week' } as const;
  expect(relativeDateRange('2027-01-01', filter)).toEqual({ start:'2026-12-18',end:'2027-01-01' });
  expect(relativeDateRange('2027-01-02', filter)).toEqual({ start:'2026-12-19',end:'2027-01-02' });
 });
 it('按日历月和年计算，月末及闰日不溢出', () => {
  expect(relativeDateRange('2026-03-31', {direction:'past',amount:1,unit:'month'})).toEqual({start:'2026-02-28',end:'2026-03-31'});
  expect(relativeDateRange('2024-02-29', {direction:'future',amount:1,unit:'year'})).toEqual({start:'2024-02-29',end:'2025-02-28'});
 });
});
