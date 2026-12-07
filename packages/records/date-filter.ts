import {addDays,addWeeks,addMonths,addYears,startOfWeek,endOfWeek,startOfMonth,endOfMonth,startOfYear,endOfYear,format,parseISO} from 'date-fns';
export type RecordDateFilter={mode:'current'|'past'|'future'|'all'|'custom';unit:'day'|'week'|'month'|'year';count:number;start?:string;end?:string};
export const defaultRecordDateFilter:RecordDateFilter={mode:'current',unit:'week',count:1};
export function recordFilterLabel(filter:RecordDateFilter):string{
 if(filter.mode==='all')return '全部日期';
 if(filter.mode==='custom')return '自定义日期';
 if(filter.mode==='current')return {day:'今日',week:'本周',month:'本月',year:'本年'}[filter.unit];
 return `${filter.mode==='past'?'过去':'未来'} ${filter.count} ${{day:'天',week:'周',month:'月',year:'年'}[filter.unit]}`;
}
/** Legacy combined filters become exclusive views; status views must include every date. */
export function normalizeRecordFilter(value:{dateFilter?:RecordDateFilter;completion?:'completed'|'pending'}){
 return {dateFilter:value.completion?{...(value.dateFilter??defaultRecordDateFilter),mode:'all' as const}:value.dateFilter??defaultRecordDateFilter,completion:value.completion};
}
export function recordDateRange(filter:RecordDateFilter,currentDate:string):{start?:string;end?:string}{
 if(filter.mode==='all')return {};
 if(filter.mode==='custom')return {start:filter.start,end:filter.end};
 const date=parseISO(currentDate),count=Math.max(1,Math.min(999,Math.floor(filter.count)||1));
 const print=(value:Date)=>format(value,'yyyy-MM-dd');
 if(filter.mode==='current'){
  const ranges={day:[date,date],week:[startOfWeek(date,{weekStartsOn:1}),endOfWeek(date,{weekStartsOn:1})],month:[startOfMonth(date),endOfMonth(date)],year:[startOfYear(date),endOfYear(date)]};
  const [start,end]=ranges[filter.unit];return {start:print(start),end:print(end)};
 }
 const shift={day:addDays,week:addWeeks,month:addMonths,year:addYears}[filter.unit];
 return filter.mode==='past'?{start:print(shift(date,-count)),end:currentDate}:{start:currentDate,end:print(shift(date,count))};
}
