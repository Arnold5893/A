import {expect,it} from 'vitest';
import {formatDuration,minutesText,parseDurationInput} from '../../packages/records/duration.js';

const seconds=(input:string)=>parseDurationInput(input).seconds;

it('把常用写法折算成秒数',()=>{
 expect(seconds('15')).toBe(900);
 expect(seconds('15 分钟')).toBe(900);
 expect(seconds('15min')).toBe(900);
 expect(seconds('90m')).toBe(5400);
 expect(seconds('1h')).toBe(3600);
 expect(seconds('1.5h')).toBe(5400);
 expect(seconds('1h30')).toBe(5400);
 expect(seconds('1 小时 30 分')).toBe(5400);
 expect(seconds('1:30')).toBe(5400);
 expect(seconds('0:45')).toBe(2700);
});

it('空白表示清空，无法识别与负数直接报错而不是留下幽灵状态',()=>{
 expect(parseDurationInput('   ')).toEqual({seconds:null,error:null});
 expect(parseDurationInput('15min 左右').error).toContain('无法识别');
 expect(parseDurationInput('abc').error).toBeTruthy();
 expect(parseDurationInput('-5').error).toBe('用时不能为负数');
 expect(parseDurationInput('1:90').error).toContain('0–59');
});

it('格式化按量级切换单位，不使用两位小数',()=>{
 expect(formatDuration(900)).toBe('15 分钟');
 expect(formatDuration(8100)).toBe('2 小时 15 分');
 expect(formatDuration(7200)).toBe('2 小时');
 expect(formatDuration(30)).toBe('30 秒');
 expect(formatDuration(0)).toBe('0 分钟');
 expect(formatDuration(null)).toBe('');
 expect(minutesText(900)).toBe('15');
 expect(minutesText(5400)).toBe('90');
});
