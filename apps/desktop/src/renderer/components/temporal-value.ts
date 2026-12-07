import {dateOnly} from '../../../../../packages/date/index.js';
export type TemporalMode='time'|'datetime-local';
export function normalizeTemporalValue(raw:string,mode:TemporalMode){
 const value=raw.trim();if(!value)return '';
 const match=(mode==='time'?/^(\d{1,2}):(\d{1,2})$/:/^(\d{4}-\d{1,2}-\d{1,2})[T ](\d{1,2}):(\d{1,2})$/).exec(value);
 if(!match)throw Error(mode==='time'?'请输入有效时间，例如 09:05':'请输入有效日期和时间，例如 2026-12-06 09:05');
 const hour=Number(match[mode==='time'?1:2]),minute=Number(match[mode==='time'?2:3]);if(hour>23||minute>59)throw Error('小时应为 00–23，分钟应为 00–59');
 const time=`${String(hour).padStart(2,'0')}:${String(minute).padStart(2,'0')}`;
 return mode==='time'?time:`${dateOnly(match[1])}T${time}`;
}
