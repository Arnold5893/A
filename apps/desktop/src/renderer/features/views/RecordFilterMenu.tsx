import {useState} from 'react';
import * as Popover from '@radix-ui/react-popover';
import {CalendarDays,Check,CheckCheck,ChevronRight,Circle,ListFilter,Rows3} from 'lucide-react';
import {type RecordDateFilter,defaultRecordDateFilter,recordFilterLabel} from '../../../../../../packages/records/date-filter.js';
import {IconButton} from '../../components/ui';
import {DateRangeFilterPanel} from '../../components/DateRangeFilterPanel';
export function RecordFilterMenu({value,completion,currentDate,onChange,onCompletion}:{value:RecordDateFilter;completion?:'completed'|'pending';currentDate:string;onChange:(value:RecordDateFilter)=>void;onCompletion:(value:'completed'|'pending'|undefined)=>void}){
 const [open,setOpen]=useState(false),[timeOpen,setTimeOpen]=useState(false);
 const timeSelected=!completion&&value.mode!=='all';
 return <Popover.Root open={open} onOpenChange={next=>{setOpen(next);if(!next)setTimeOpen(false);}}><Popover.Trigger asChild><IconButton label="筛选" active={timeSelected||!!completion}><ListFilter size={17}/></IconButton></Popover.Trigger><Popover.Portal><Popover.Content className="popover record-filter-menu" aria-label="记录筛选" align="end" sideOffset={8} collisionPadding={8}>
 <Popover.Root open={timeOpen} onOpenChange={next=>{setTimeOpen(next);if(next&&(value.mode==='all'||completion))onChange(defaultRecordDateFilter);}}>
 <Popover.Trigger asChild><button type="button" className={`menu-item ${timeSelected?'selected':''}`} aria-pressed={timeSelected}><CalendarDays size={16}/><span>按时间筛选</span><small>{timeSelected?recordFilterLabel(value):''}</small><ChevronRight size={14}/></button></Popover.Trigger>
 <Popover.Portal><Popover.Content className="popover date-range-filter-popover" aria-label="按时间筛选" side="left" align="start" sideOffset={8} collisionPadding={8}>
 <DateRangeFilterPanel value={value} currentDate={currentDate} onChange={onChange}/>
 </Popover.Content></Popover.Portal></Popover.Root>
 {([['未完成','pending',Circle],['已完成','completed',CheckCheck],['全部',undefined,Rows3]] as const).map(([label,key,Icon])=>{const selected=key?completion===key:!completion&&value.mode==='all';return <button type="button" key={label} className={`menu-item ${selected?'selected':''}`} aria-pressed={selected} onClick={()=>{onCompletion(key);setOpen(false);}}><Icon size={16}/><span>{label}</span>{selected&&<Check size={14}/>}</button>;})}
 </Popover.Content></Popover.Portal></Popover.Root>;
}
