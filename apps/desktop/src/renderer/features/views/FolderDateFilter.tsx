import { useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { ChevronLeft, ChevronRight, ListFilter } from 'lucide-react';
import { addDays, addMonths, format, isSameMonth, parseISO, startOfMonth, startOfWeek } from 'date-fns';
import { IconButton } from '../../components/ui';
type FilterValue = { start: string | null; end: string | null };
export function FolderDateFilter({ value, onChange, currentDate }: { value: FilterValue; onChange: (value: FilterValue) => void; currentDate: string }) {
 const [open, setOpen] = useState(false), [month, setMonth] = useState(() => parseISO(value.start ?? currentDate));
 const [anchor, setAnchor] = useState<string | null>(null), [hoverDate, setHoverDate] = useState<string | null>(null);
 const range = value;
 const preview = anchor ? { start: anchor < (hoverDate ?? anchor) ? anchor : (hoverDate ?? anchor), end: anchor > (hoverDate ?? anchor) ? anchor : (hoverDate ?? anchor) } : range;
 const cancelSelection = () => { setAnchor(null); setHoverDate(null); };
 const first = startOfWeek(startOfMonth(month), { weekStartsOn: 0 });
 const chooseDate = (date: string) => {
  if (!anchor) {
   setAnchor(date); setHoverDate(date);
  } else {
   onChange({ start: anchor < date ? anchor : date, end: anchor > date ? anchor : date });
   cancelSelection();
  }
 };
 return <Popover.Root open={open} onOpenChange={next => { setOpen(next); cancelSelection(); if (next) setMonth(parseISO(range.start ?? currentDate)); }}>
  <Popover.Trigger asChild><IconButton label="筛选文档" active={!!value.start || !!value.end}><ListFilter size={17}/></IconButton></Popover.Trigger>
  <Popover.Portal><Popover.Content className="popover folder-date-filter" aria-label="文档日期筛选" side="bottom" align="end" sideOffset={8} collisionPadding={8}>
   <div className="month-head"><strong>{format(month, 'yyyy年M月')}</strong><span/><IconButton label="筛选上个月" onClick={() => setMonth(addMonths(month, -1))}><ChevronLeft size={17}/></IconButton><IconButton label="筛选下个月" onClick={() => setMonth(addMonths(month, 1))}><ChevronRight size={17}/></IconButton></div>
   <p className="folder-range-instruction" aria-live="polite">{anchor ? '请选择结束日期 · 再次点击同一天可选择单日' : '点击起始日期，再点击结束日期'}</p>
   <div className="folder-filter-calendar" aria-label="筛选日期日历" onMouseLeave={() => setHoverDate(null)}>{'日一二三四五六'.split('').map(day => <span className="weekday" key={day}>{day}</span>)}
    {Array.from({length:42}, (_, index) => { const day = addDays(first, index), date = format(day, 'yyyy-MM-dd'); const isStart = date === preview.start, isEnd = date === preview.end, inRange = !!preview.start && !!preview.end && date >= preview.start && date <= preview.end;
     return <button type="button" key={date} aria-label={date} aria-pressed={isStart || isEnd} className={`${isSameMonth(day,month) ? '' : 'other-month'} ${inRange ? 'in-range' : ''} ${isStart ? 'range-start' : ''} ${isEnd ? 'range-end' : ''} ${index % 7 === 0 ? 'week-start' : ''} ${index % 7 === 6 ? 'week-end' : ''} ${anchor ? 'range-preview' : ''} ${date === currentDate ? 'is-today' : ''}`} onMouseEnter={() => { if(anchor) setHoverDate(date); }} onFocus={() => { if(anchor) setHoverDate(date); }} onClick={() => chooseDate(date)}><span className="folder-calendar-day">{format(day,'d')}</span></button>;
    })}
   </div>
   <footer><span>按文档所属日期筛选</span><button type="button" onClick={() => { onChange({ start:null,end:null }); cancelSelection(); }}>清除筛选</button></footer>
  </Popover.Content></Popover.Portal>
 </Popover.Root>;
}
