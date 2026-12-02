import { expect, it } from 'vitest';
import { planInputAction } from '../../apps/desktop/src/renderer/features/editor/plan-input';
import { rescheduleTimestamp } from '../../packages/date/index.js';
it('计划框 Enter、换行、退出及输入法确认互相独立',()=>{
 expect(planInputAction('Enter',false,false,'事项',true)).toBe('next');
 expect(planInputAction('Enter',true,false,'事项',true)).toBe('native');
 expect(planInputAction('Enter',false,false,'  ',true)).toBe('exit');
 expect(planInputAction('Enter',false,true,'中文候选',true)).toBe('native');
 expect(planInputAction('ArrowDown',false,false,'最后一行',true)).toBe('exit');
 expect(planInputAction('ArrowDown',false,false,'第一行\n第二行',false)).toBe('native');
});
it('跨夏令时改期保留本地时间与跨日结束偏移',()=>{
 expect(rescheduleTimestamp('2025-03-08T14:00:00Z','2025-03-08','2025-03-09','America/New_York')).toBe('2025-03-09T13:00:00.000Z');
 expect(rescheduleTimestamp('2025-03-09T16:00:00Z','2025-03-08','2025-03-09','America/New_York')).toBe('2025-03-10T16:00:00.000Z');
});
