import { useEffect, useRef, useState } from 'react';
import '../../calendar-theme.css';
import { useQuery } from '@tanstack/react-query';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  MoreHorizontal,
  X,
} from 'lucide-react';
import { addMonths, format, startOfMonth } from 'date-fns';
import { formatInTimeZone } from 'date-fns-tz';
import { CalendarMonth } from './CalendarMonth';
import { CalendarTimeGrid, timeGridDates } from './CalendarTimeGrid';
import { YearView } from './YearView';
import { clockMinute } from './time-grid-layout';
import { monthWeeks, type MonthDisplay } from './calendar-model';
import { today, shiftDay, timestamp } from '../../../../../../packages/date/index.js';
import { allTasks, api, invalidate, useAction, useApp } from '../../lib/api';
import { ContextCard, type CardPoint } from '../../components/ContextCard';
import { TemporalInput } from '../../components/TemporalInput';
import { IconButton, LoadState, Menu, Modal, Field, FieldFeedback } from '../../components/ui';
import { useShortcuts } from '../../lib/shortcuts';




export function CalendarView({ embedded = false,onRemove }: { embedded?: boolean;onRemove?:()=>void }) {
  const { bootstrap, openTask, notify, navigate, refresh } = useApp();
  const zone = bootstrap.user.timezone;
  const container = useRef<HTMLDivElement>(null);
  const [zoom,setZoom]=useState(1);const hourHeight=[72,108,180,300][zoom];
  const [mode, setMode] = useState('dayGridMonth');
  const [range, setRange] = useState({
    start: shiftDay(today(zone), -35),
    end: shiftDay(today(zone), 35),
  });
  const [selected, setSelected] = useState<string | null>(null);
  const [focusDate,setFocusDate]=useState(()=>today(zone));
  const [viewRevision,setViewRevision]=useState(0);
  type DisplaySettings={display:MonthDisplay;showTimes:boolean};
  const [displaySettings,setDisplaySettings]=useState<DisplaySettings>({display:'preview',showTimes:true});
  const {display,showTimes}=displaySettings;
  const displayLoaded=useRef(false),displayRequest=useRef(0);
  const savedDisplay=useRef(displaySettings),chosenDisplay=useRef(displaySettings),displaySave=useRef<Promise<void>>(Promise.resolve());
  const displayPreference=useQuery({queryKey:['preference','calendar-display'],queryFn:()=>api<{settings:Partial<DisplaySettings>}|null>('preference',{contextKey:'calendar-display'})});
  useEffect(()=>{if(displayLoaded.current||!displayPreference.isSuccess)return;displayLoaded.current=true;const value=displayPreference.data?.settings;
    const next:DisplaySettings={display:value?.display==='week'?'week':'preview',showTimes:typeof value?.showTimes==='boolean'?value.showTimes:true};
    setDisplaySettings(next);savedDisplay.current=next;chosenDisplay.current=next;
  },[displayPreference.data,displayPreference.isSuccess]);
  const changeDisplaySettings=(patch:Partial<DisplaySettings>)=>{displayLoaded.current=true;const request=++displayRequest.current,next={...chosenDisplay.current,...patch};chosenDisplay.current=next;setDisplaySettings(next);
    displaySave.current=displaySave.current.then(()=>api('savePreference',{contextKey:'calendar-display',...next})).then(()=>{savedDisplay.current=next;},error=>{if(request===displayRequest.current){chosenDisplay.current=savedDisplay.current;setDisplaySettings(savedDisplay.current);}notify(error.message);});
  };
  const navigatePeriod=(step:number)=>{setViewRevision(value=>value+1);setSelected(null);if(mode==='year')setFocusDate(value=>format(addMonths(startOfMonth(new Date(`${value}T12:00:00`)),step*12),'yyyy-MM-dd'));else if(mode==='dayGridMonth')setFocusDate(value=>format(addMonths(startOfMonth(new Date(`${value}T12:00:00`)),step),'yyyy-MM-dd'));else setFocusDate(value=>shiftDay(value,step*(mode==='timeGridWeek'?7:1)));};
  const goToday=()=>{setViewRevision(value=>value+1);setSelected(null);setFocusDate(today(zone));};
  const changeMode=(value:string)=>{setMode(value);setSelected(null);};
  useEffect(()=>{if(mode==='year')return;const dates=mode==='dayGridMonth'?monthWeeks(focusDate).flat():timeGridDates(focusDate,mode==='timeGridDay'?'day':'week');setRange({start:dates[0],end:dates.at(-1)!});},[focusDate,mode]);
  const [height, setHeight] = useState(embedded ? 450 : 720);
  const { run, pending } = useAction();
  const [context,setContext]=useState<{point:CardPoint;date:string|null}|null>(null);
  const [entry,setEntry]=useState<{date:string|null;title:string;startTime?:string;endTime?:string}|null>(null);
  const [entryError,setEntryError]=useState('');
  useEffect(()=>setEntryError(''),[entry?.date]);
  const query = useQuery({
    queryKey: ['calendar', range.start, range.end],
    queryFn: () => allTasks('calendar', range),
  });

  useShortcuts({
    '[': () => navigatePeriod(-1),
    ']': () => navigatePeriod(1),
    'Mod+ArrowLeft': () => navigatePeriod(-1),
    'Mod+ArrowRight': () => navigatePeriod(1),
    'Alt+ArrowLeft': () => navigatePeriod(-1),
    'Alt+ArrowRight': () => navigatePeriod(1),
    'T': goToday,
    'M': () => {
      changeMode('dayGridMonth');
    },
    'W': () => {
      changeMode('timeGridWeek');
    },
    'D': () => {
      changeMode('timeGridDay');
    },
  }, !embedded);

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      const next = embedded
        ? Math.max(300, Math.min(560, element.clientWidth * 0.65))
        : Math.max(260, Math.min(980, (element.closest('.canvas')?.clientHeight ?? window.innerHeight) - 125));
      setHeight(Math.round(next));
    });
    observer.observe(element);
    const canvas=element.closest('.canvas');if(canvas)observer.observe(canvas);
    return () => observer.disconnect();
  }, [embedded, selected]);

  const add = async (taskTitle: string, date: string | null, start?:string, end?:string) => {
    if (!!start!==!!end) throw new Error('请同时填写开始和结束时间');
    await api('createTask', { title: taskTitle, recordDate: date, directCalendar: true,...(date&&start&&end?{scheduledStart:timestamp(date,start,zone),scheduledEnd:timestamp(end<=start?shiftDay(date,1):date,end,zone)}:{}) });
    invalidate();
  };
  const visibleDates=timeGridDates(focusDate,mode==='timeGridDay'?'day':'week');
  const title=mode==='timeGridDay'?format(new Date(`${focusDate}T12:00:00`),'yyyy年M月d日'):`${visibleDates[0]} — ${visibleDates.at(-1)}`;

  return (
    <div
      className={`calendar-view calendar-without-undated ${embedded ? 'embedded' : ''} `}
      ref={container}
      onContextMenu={event=>{event.preventDefault();event.stopPropagation();const cell=(event.target as HTMLElement).closest<HTMLElement>('[data-calendar-date]');setContext({point:{x:event.clientX,y:event.clientY},date:cell?.dataset.calendarDate??selected??today(zone)});}}
    >
      <div className="calendar-toolbar">
        <h2>{mode==='year'?`${focusDate.slice(0,4)}年`:mode==='dayGridMonth'?format(new Date(`${focusDate}T12:00:00`),'yyyy年M月'):title}</h2>
        <div className="calendar-nav">
          <IconButton label={`上一时段`} data-no-tooltip="" onClick={() => navigatePeriod(-1)}><ChevronLeft size={18}/></IconButton>
          <button type="button" className="calendar-today" aria-label="回到今天" data-no-tooltip="" onClick={goToday}>今天</button>
          <IconButton label={`下一时段`} data-no-tooltip="" onClick={() => navigatePeriod(1)}><ChevronRight size={18}/></IconButton>

        </div>
        <span className="spacer" />
        {(mode==='timeGridWeek'||mode==='timeGridDay')&&<div className="time-grid-zoom"><IconButton label="缩小时间轴" disabled={zoom===0} onClick={()=>setZoom(value=>value-1)}>−</IconButton><span>{Math.round(hourHeight/108*100)}%</span><IconButton label="放大时间轴" disabled={zoom===3} onClick={()=>setZoom(value=>value+1)}>+</IconButton></div>}
        <div className="segmented">
          {[
            ['dayGridMonth', '月'],
            ['timeGridWeek', '周'],
            ['timeGridDay', '日'],
            ['year', '年'],
          ].map(([key, label]) => (
            <button
              key={key}
              className={mode === key ? 'selected' : ''}
              onClick={() => {
                changeMode(key);
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <Menu trigger={<IconButton label="日历显示选项" data-no-tooltip=""><MoreHorizontal size={18}/></IconButton>}>
          <div className="menu-label">显示方式</div>
          <button type="button" className={`menu-item ${display==='preview'?'selected':''}`} role="menuitemradio" aria-checked={display==='preview'} onClick={()=>changeDisplaySettings({display:'preview'})}>当天浮层</button>
          <button type="button" className={`menu-item ${display==='week'?'selected':''}`} role="menuitemradio" aria-checked={display==='week'} onClick={()=>changeDisplaySettings({display:'week'})}>整周展开</button>
          <label className="switch-row"><input type="checkbox" checked={showTimes} onChange={event=>changeDisplaySettings({showTimes:event.target.checked})}/><span>显示具体时间</span></label>
        </Menu>
      </div>
      {query.error ? (
        <LoadState error={query.error} retry={() => void query.refetch()} />
      ) : (
        <div className="calendar-body">
          <div className={`calendar-grid ${mode === 'dayGridMonth' ? 'month-calendar-grid' : ''} ${mode === 'year' ? 'year-calendar-grid' : ''}`} style={{'--calendar-grid-height':(mode==='dayGridMonth'?height-35:height)+'px', ...(mode==='year'?{height:height+'px'}:{})} as React.CSSProperties}>
            {mode === 'year' ? <YearView year={Number(focusDate.slice(0,4))} today={today(zone)} onPick={date=>{setFocusDate(date);changeMode('dayGridMonth');}} /> : mode === 'dayGridMonth' ? <CalendarMonth key={`${focusDate.slice(0,7)}:${viewRevision}`} date={focusDate} today={today(zone)} tasks={query.data??[]} height={height} display={display} showTimes={showTimes} onDate={setSelected} onAddTask={date=>setEntry({date,title:''})}/> : <CalendarTimeGrid tasks={query.data??[]} date={focusDate} mode={mode==='timeGridDay'?'day':'week'} zone={zone} height={height} hourHeight={hourHeight} showTimes={showTimes} onDate={setSelected} onAdd={(date,minute)=>setEntry({date,title:'',startTime:clockMinute(minute),endTime:clockMinute((minute+30)%1440)})}/>}
          </div>
          {selected && (mode === 'timeGridWeek' || mode === 'timeGridDay') && (
            <aside className="day-panel">
              <header>
                <strong>{selected}</strong>
                <IconButton label="关闭当天安排" onClick={() => setSelected(null)}>
                  <X size={17} />
                </IconButton>
              </header>
              <button className="button subtle" onClick={()=>setEntry({date:selected,title:''})}>新增事项</button>
              <div className="day-tasks">
                {query.data
                  ?.filter((task) => task.recordDate === selected)
                  .map((task) => (
                    <button
                      key={task.id}
                      onClick={() => openTask(task)}
                      className={`day-task ${task.completed ? 'completed' : ''}`}
                    >
                      <span className="task-checkbox">{task.completed ? '✓' : ''}</span>
                      {task.title || '未命名事项'}
                      {task.scheduledStart && (
                        <small>{formatInTimeZone(task.scheduledStart, zone, 'HH:mm')}</small>
                      )}
                    </button>
                  ))}
              </div>

            </aside>
          )}
        </div>
      )}
      <Modal open={!!entry} onOpenChange={open=>{if(!open)setEntry(null);}} title="新建事项" size="compact">
        <form className="modal-form" onSubmit={event=>{event.preventDefault();if(entry?.title.trim())void run(async()=>{setEntryError('');try{await add(entry.title.trim(),entry.date,entry.startTime,entry.endTime);setEntry(null);}catch(error){setEntryError((error as Error).message);}});}}>
          <p className="task-entry-date"><CalendarDays size={14}/><time>{entry?.date??'未安排日期'}</time></p><Field label="事项名称"><input autoFocus aria-label="新事项名称" placeholder="输入事项名称" value={entry?.title??''} disabled={pending} onChange={event=>setEntry(value=>value?{...value,title:event.target.value}:value)} onKeyDown={event=>{if(event.key==='Enter'&&(event.nativeEvent.isComposing||event.nativeEvent.keyCode===229))event.preventDefault();}}/></Field>
          {entry?.date&&<div className="form-columns"><Field label="开始时间"><TemporalInput label="新事项开始时间" disabled={pending} zone={zone} value={entry.startTime??''} onChange={value=>setEntry(current=>current?{...current,startTime:value}:current)}/></Field><Field label="结束时间"><TemporalInput label="新事项结束时间" disabled={pending} zone={zone} value={entry.endTime??''} onChange={value=>setEntry(current=>current?{...current,endTime:value}:current)}/></Field></div>}
          <footer className="modal-footer"><FieldFeedback message={entryError}/><button type="submit" className="button primary" disabled={pending||!entry?.title.trim()}>创建</button></footer>
        </form>
      </Modal>
      <ContextCard point={context?.point??null} onClose={()=>setContext(null)}><button className="menu-item" onClick={()=>{const date=context?.date??today(zone);setContext(null);void run(async()=>{const plan=await api<{documentId:string}>('ensureDaily',{date});await refresh();navigate({kind:'node',id:plan.documentId});});}}>打开当天计划</button>{onRemove&&<button className="menu-item danger" onClick={()=>{setContext(null);onRemove();}}>删除日历</button>}</ContextCard>
    </div>
  );
}
