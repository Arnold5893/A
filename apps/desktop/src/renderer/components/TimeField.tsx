import {useState} from 'react';
import * as Popover from '@radix-ui/react-popover';
import {ChevronDown} from 'lucide-react';
import {formatInTimeZone} from 'date-fns-tz';
import {shiftDay,timestamp} from '../../../../../packages/date/index.js';
import {formatDuration,minutesText,parseDurationInput} from '../../../../../packages/records/duration.js';
import {userFacingError} from '../../../../../packages/contracts/user-error.js';
import {TemporalInput} from './TemporalInput';

export type TimeMode='duration'|'interval';
export interface TimeFieldValue{mode:TimeMode;seconds:number|null;start:string|null;end:string|null}

const dayOf=(value:string,zone:string)=>formatInTimeZone(value,zone,'yyyy-MM-dd');

/**
 * 时长/起止时间的折叠字段。计划与实际用时共用：未展开时只显示当前值，
 * 展开后在一张卡片里选口径并填写，避免把两种录入方式并排堆在详情页里。
 *
 * 记录本身已有日期时只填时分：日期就是这条记录的日期，不必在每次录入时重复。
 * 结束早于开始视为跨到次日（如 22:00 — 01:00），这是夜间安排的常见写法。
 */
export function TimeField({label,emptyLabel,startLabel,endLabel,date,value,zone,disabled=false,onSave}:{label:string;emptyLabel:string;startLabel:string;endLabel:string;date?:string|null;value:TimeFieldValue;zone:string;disabled?:boolean;onSave:(next:TimeFieldValue)=>Promise<void>}){
 const timeOnly=!!date;
 const [open,setOpen]=useState(false);
 const [mode,setMode]=useState<TimeMode>(value.mode);
 const [text,setText]=useState(minutesText(value.seconds));
 const [start,setStart]=useState(clock(value.start,zone,timeOnly));
 const [end,setEnd]=useState(clock(value.end,zone,timeOnly));
 const [pending,setPending]=useState(false);
 const [error,setError]=useState('');

 const reset=()=>{setMode(value.mode);setText(minutesText(value.seconds));setStart(clock(value.start,zone,timeOnly));setEnd(clock(value.end,zone,timeOnly));setError('');};
 const changeOpen=(next:boolean)=>{if(pending)return;if(next)reset();setOpen(next);};
 const parsed=parseDurationInput(text);
 const overnight=timeOnly&&!!start&&!!end&&end<start;

 const submit=async(next:TimeFieldValue)=>{
  setPending(true);setError('');
  try{await onSave(next);setOpen(false);}
  catch(e){setError(userFacingError(e));}
  finally{setPending(false);}
 };

 const apply=async()=>{
  if(mode==='duration'){
   if(parsed.error&&text.trim()){setError(parsed.error);return;}
   await submit({mode:'duration',seconds:parsed.seconds,start:null,end:null});
   return;
  }
  if(!start&&!end){await submit({mode:'interval',seconds:null,start:null,end:null});return;}
  if(!start||!end){setError('请同时填写开始和结束时间');return;}
  if(timeOnly){
   if(start===end){setError('结束时间应晚于开始时间');return;}
   const from=timestamp(date!,start,zone);
   const to=timestamp(overnight?shiftDay(date!,1):date!,end,zone);
   await submit({mode:'interval',seconds:(Date.parse(to)-Date.parse(from))/1000,start:from,end:to});
   return;
  }
  const from=timestamp(start.slice(0,10),start.slice(11,16),zone),to=timestamp(end.slice(0,10),end.slice(11,16),zone);
  if(Date.parse(to)<Date.parse(from)){setError('结束不能早于开始，请检查日期');return;}
  await submit({mode:'interval',seconds:(Date.parse(to)-Date.parse(from))/1000,start:from,end:to});
 };

 const summary=value.mode==='interval'&&value.start&&value.end
  ?timeOnly
   ?`${formatInTimeZone(value.start,zone,'HH:mm')} — ${dayOf(value.end,zone)>dayOf(value.start,zone)?'次日 ':''}${formatInTimeZone(value.end,zone,'HH:mm')}`
   :`${formatInTimeZone(value.start,zone,'MM-dd HH:mm')} — ${formatInTimeZone(value.end,zone,'MM-dd HH:mm')}`
  :value.seconds!=null&&value.seconds>0?formatDuration(value.seconds):emptyLabel;

 return <Popover.Root open={open} onOpenChange={changeOpen}>
  <Popover.Trigger asChild><button type="button" className="time-field-trigger" aria-label={`编辑${label}`} aria-expanded={open} disabled={disabled}>{summary}<ChevronDown size={14}/></button></Popover.Trigger>
  <Popover.Portal><Popover.Content className="popover time-field-card" align="start" sideOffset={6} aria-label={`${label}设置`}>
   <div className="time-field-head">
    <div className="time-mode-switch" role="tablist" aria-label={`${label}录入方式`}>
     <button type="button" role="tab" aria-selected={mode==='duration'} className={mode==='duration'?'selected':''} onClick={()=>{setMode('duration');setError('');}}>时长</button>
     <button type="button" role="tab" aria-selected={mode==='interval'} className={mode==='interval'?'selected':''} onClick={()=>{setMode('interval');setError('');}}>起止时间</button>
    </div>
   </div>
   {mode==='duration'
    ?<label className="time-field-duration"><input aria-label={`${label}分钟`} value={text} placeholder="如 45" disabled={pending} onChange={event=>{setText(event.target.value);setError('');}} onKeyDown={event=>{if(event.key==='Enter'&&!event.nativeEvent.isComposing){event.preventDefault();void apply();}}}/><span>分钟</span></label>
    :<div className="time-field-range"><div className="time-field-row"><span>开始</span><TemporalInput mode={timeOnly?'time':'datetime-local'} label={startLabel} value={start} zone={zone} disabled={pending} onChange={value=>{setStart(value);setError('');}}/></div><div className="time-field-row"><span>结束</span><TemporalInput mode={timeOnly?'time':'datetime-local'} label={endLabel} value={end} zone={zone} disabled={pending} onChange={value=>{setEnd(value);setError('');}}/></div></div>}
   {overnight&&!error&&<p className="time-field-hint">结束早于开始，按次日 {end} 记录。</p>}
   {error&&<p className="error time-field-error" role="alert">{error}</p>}
   <footer className="time-field-footer"><button type="button" className="button subtle" disabled={pending} onClick={()=>void submit({mode,seconds:null,start:null,end:null})}>清除</button><span className="spacer"/><button type="button" className="button primary" disabled={pending||(mode==='duration'&&!!parsed.error&&!!text.trim())} onClick={()=>void apply()}>{pending?'保存中…':'保存'}</button></footer>
  </Popover.Content></Popover.Portal>
 </Popover.Root>;
}

const clock=(value:string|null|undefined,zone:string,timeOnly:boolean)=>value?formatInTimeZone(value,zone,timeOnly?'HH:mm':"yyyy-MM-dd'T'HH:mm"):'';
