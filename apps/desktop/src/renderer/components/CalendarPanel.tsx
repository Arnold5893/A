import {useEffect,useState} from 'react';
import {ChevronLeft,ChevronRight} from 'lucide-react';
import {addDays,addMonths,format,isSameMonth,startOfMonth,startOfWeek} from 'date-fns';
import {today} from '../../../../../packages/date/index.js';
export function CalendarPanel({value,zone,onChange}:{value:string|null;zone:string;onChange:(date:string)=>void}){
 const [month,setMonth]=useState(()=>new Date(`${value??today(zone)}T12:00:00`));
 useEffect(()=>{if(value)setMonth(new Date(`${value}T12:00:00`));},[value]);
 const first=startOfWeek(startOfMonth(month),{weekStartsOn:1});
 return <><div className="month-head"><strong>{format(month,'yyyy 年 M 月')}</strong><span/><button type="button" className="icon-button" aria-label="上个月" data-no-tooltip="" onClick={()=>setMonth(addMonths(month,-1))}><ChevronLeft size={16}/></button><button type="button" className="icon-button" aria-label="下个月" data-no-tooltip="" onClick={()=>setMonth(addMonths(month,1))}><ChevronRight size={16}/></button></div>
 <div className="date-grid">{'一二三四五六日'.split('').map(day=><span className="weekday" key={day}>{day}</span>)}{Array.from({length:42},(_,index)=>{const day=addDays(first,index),key=format(day,'yyyy-MM-dd');return <button type="button" key={key} aria-label={key} aria-pressed={value===key} className={`${value===key?'selected':''} ${isSameMonth(day,month)?'':'muted'}`} onClick={()=>onChange(key)}>{format(day,'d')}</button>;})}</div></>;
}
