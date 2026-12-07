import {useEffect,useState} from 'react';
import {ChevronDown,ChevronLeft,ChevronRight} from 'lucide-react';
import {addDays,addMonths,format,isSameMonth,parseISO,startOfMonth,startOfWeek} from 'date-fns';
import {type RecordDateFilter,recordDateRange} from '../../../../../packages/records/date-filter.js';
import {IconButton} from './ui';
import './date-range-filter.css';

export function DateRangeFilterPanel({value,currentDate,onChange}:{value:RecordDateFilter;currentDate:string;onChange:(value:RecordDateFilter)=>void}){
 const [month,setMonth]=useState(()=>parseISO(value.mode==='custom'&&value.start?value.start:currentDate));
 const [anchor,setAnchor]=useState<string|null>(null),[hover,setHover]=useState<string|null>(null),[countText,setCountText]=useState(String(value.count)),[pickingCustom,setPickingCustom]=useState(false);
 useEffect(()=>setCountText(String(value.count)),[value.count]);
 const range=recordDateRange(value,currentDate),other=hover??anchor;
 const preview=anchor&&other?{start:anchor<other?anchor:other,end:anchor>other?anchor:other}:range;
 const first=startOfWeek(startOfMonth(month),{weekStartsOn:0});
 const change=(next:RecordDateFilter)=>{setAnchor(null);setHover(null);setPickingCustom(false);onChange(next);};
 const choose=(date:string)=>{if(!anchor){setAnchor(date);setHover(date);setPickingCustom(true);}else change({...value,mode:'custom',start:anchor<date?anchor:date,end:anchor>date?anchor:date});};
 const mode=pickingCustom?'custom':value.mode;
 return <div className="date-range-filter-panel">
  <div className="date-range-controls"><span className="date-range-select"><select aria-label="时间范围" value={mode} onChange={event=>{if(event.target.value==='custom'){setPickingCustom(true);setAnchor(null);setHover(null);}else change({...value,mode:event.target.value as RecordDateFilter['mode']});}}><option value="current">本</option><option value="past">过去</option><option value="future">未来</option><option value="custom">自定义</option><option value="all">全部时间</option></select><ChevronDown size={14} aria-hidden="true"/></span>{(mode==='current'||mode==='past'||mode==='future')&&<>{mode!=='current'&&<input aria-label="时间数量" inputMode="numeric" value={countText} onChange={event=>{const text=event.target.value;if(!/^\d*$/.test(text))return;setCountText(text);const count=Number(text);if(Number.isInteger(count)&&count>=1&&count<=999)change({...value,count});}} onBlur={()=>setCountText(String(value.count))}/>}<span className="date-range-select"><select aria-label="时间单位" value={value.unit} onChange={event=>change({...value,unit:event.target.value as RecordDateFilter['unit']})}><option value="day">{mode==='current'?'日':'天'}</option><option value="week">周</option><option value="month">月</option><option value="year">年</option></select><ChevronDown size={14} aria-hidden="true"/></span></>}</div>
  <div className="date-range-month"><strong>{format(month,'yyyy年M月')}</strong><span/><IconButton label="筛选上个月" data-no-tooltip="" onClick={()=>setMonth(addMonths(month,-1))}><ChevronLeft size={16}/></IconButton><IconButton label="筛选下个月" data-no-tooltip="" onClick={()=>setMonth(addMonths(month,1))}><ChevronRight size={16}/></IconButton></div>
  <div className="date-range-calendar" aria-label="筛选日期日历" onMouseLeave={()=>setHover(null)}>{'日一二三四五六'.split('').map(day=><span className="weekday" key={day}>{day}</span>)}{Array.from({length:42},(_,index)=>{const day=addDays(first,index),date=format(day,'yyyy-MM-dd'),start=date===preview.start,end=date===preview.end,inside=!!preview.start&&!!preview.end&&date>=preview.start&&date<=preview.end;return <button type="button" key={date} aria-label={date} aria-pressed={start||end} className={`${isSameMonth(day,month)?'':'other-month'} ${inside?'in-range':''} ${start?'range-start':''} ${end?'range-end':''} ${index%7===0?'week-start':''} ${index%7===6?'week-end':''} ${date===currentDate?'is-today':''}`} onMouseEnter={()=>{if(anchor)setHover(date);}} onFocus={()=>{if(anchor)setHover(date);}} onClick={()=>choose(date)}><span>{format(day,'d')}</span></button>;})}</div>
  <footer><span aria-live="polite">{anchor?'请选择结束日期':value.mode==='custom'||value.mode==='all'?'点击日期选择起止范围':'筛选随当前日期更新'}</span><button type="button" onClick={()=>change({...value,mode:'all'})}>清除筛选</button></footer>
 </div>;
}
