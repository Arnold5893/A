import {dateOnly} from '../../../../../packages/date/index.js';
export type TemporalMode='time'|'datetime-local';
export function normalizeTemporalValue(raw:string,mode:TemporalMode){
 const value=raw.trim();if(!value)return '';
 const match=(mode==='time'?/^(\d{1,2}):(\d{1,2})$/:/^(\d{4}-\d{1,2}-\d{1,2})[T ](\d{1,2}):(\d{1,2})$/).exec(value);
 if(!match)throw Error(mode==='time'?'输入时间，例如 09:05':'格式：YYYY-MM-DD HH:mm');
 const hour=Number(match[mode==='time'?1:2]),minute=Number(match[mode==='time'?2:3]);if(hour>23||minute>59)throw Error('小时 0–23，分钟 0–59');
 const time=`${String(hour).padStart(2,'0')}:${String(minute).padStart(2,'0')}`;
 return mode==='time'?time:`${dateOnly(match[1])}T${time}`;
}
