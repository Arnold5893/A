import { useEffect, useMemo, useRef, useState } from 'react';
import FullCalendar, {
  type CalendarRef,
  type EventDropInfo,
  type EventResizeDoneInfo,
} from '@fullcalendar/react';
import dayGrid from '@fullcalendar/react/daygrid';
import timeGrid from '@fullcalendar/react/timegrid';
import interaction from '@fullcalendar/react/interaction';
import theme from '@fullcalendar/react/themes/monarch';
import zhCn from '@fullcalendar/react/locales/zh-cn';
import '@fullcalendar/react/skeleton.css';
import '@fullcalendar/react/themes/monarch/theme.css';
import '../../calendar-theme.css';
import { useQuery } from '@tanstack/react-query';
import {
  ChevronLeft,
  ChevronRight,
  MoreHorizontal,
  X,
} from 'lucide-react';
import { formatInTimeZone } from 'date-fns-tz';
import { addMonths, format, startOfMonth } from 'date-fns';
import { CalendarMonth } from './CalendarMonth';
import { CalendarTimeTask } from './CalendarTimeTask';
import { monthWeeks, type MonthDisplay } from './calendar-model';
import { today, shiftDay } from '../../../../../../packages/date/index.js';
import { allTasks, api, invalidate, patchTask, useAction, useApp } from '../../lib/api';
import { ContextCard, type CardPoint } from '../../components/ContextCard';
import { IconButton, LoadState, Menu, Modal } from '../../components/ui';
import { useShortcuts } from '../../lib/shortcuts';
import { displayCombo } from '../../lib/shortcut-keys';


const plugins = [theme, dayGrid, timeGrid, interaction];

export function CalendarView({ embedded = false,onRemove }: { embedded?: boolean;onRemove?:()=>void }) {
  const { bootstrap, openTask, notify, navigate, refresh } = useApp();
  const zone = bootstrap.user.timezone;
  const ref = useRef<CalendarRef>(null);
  const container = useRef<HTMLDivElement>(null);
  const [title, setTitle] = useState('');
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
  const navigatePeriod=(step:number)=>{setViewRevision(value=>value+1);setSelected(null);if(mode==='dayGridMonth')setFocusDate(value=>format(addMonths(startOfMonth(new Date(`${value}T12:00:00`)),step),'yyyy-MM-dd'));else if(step<0)ref.current?.getApi().prev();else ref.current?.getApi().next();};
  const goToday=()=>{setViewRevision(value=>value+1);setSelected(null);setFocusDate(today(zone));ref.current?.getApi().today();};
  const changeMode=(value:string)=>{setMode(value);setSelected(null);ref.current?.getApi().changeView(value);};
  useEffect(()=>{if(mode!=='dayGridMonth')return;const weeks=monthWeeks(focusDate);setRange({start:weeks[0][0],end:weeks.at(-1)![6]});},[focusDate,mode]);
  const [height, setHeight] = useState(embedded ? 450 : 720);
  const { run, pending } = useAction();
  const [context,setContext]=useState<{point:CardPoint;date:string|null}|null>(null);
  const [entry,setEntry]=useState<{date:string|null;title:string}|null>(null);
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

  const events = useMemo(
    () =>
      query.data
        ?.filter((task) => task.recordDate)
        .map((task) => ({
          id: task.id,
          title: task.title || '未命名事项',
          start: task.scheduledStart ?? task.recordDate!,
          ...(task.scheduledEnd ? { end: task.scheduledEnd } : {}),
          allDay: !task.scheduledStart,
          classNames: task.completed ? ['event-completed'] : [],
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--line)',
          textColor: task.completed ? 'var(--muted)' : 'var(--ink)',
        })) ?? [],
    [query.data],
  );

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

  const move = async (info: EventDropInfo | EventResizeDoneInfo) => {
    const task = query.data?.find((item) => item.id === info.event.id);
    if (!task) return;
    try {
      const date = info.event.startStr.slice(0, 10);
      await patchTask(task, {
        recordDate: date,
        scheduledStart: info.event.allDay ? null : (info.event.start?.toISOString() ?? null),
        scheduledEnd: info.event.allDay ? null : (info.event.end?.toISOString() ?? null),
      });
    } catch (error) {
      info.revert();
      notify((error as Error).message);
    }
  };

  const add = async (taskTitle: string, date: string | null) => {
    await api('createTask', { title: taskTitle, recordDate: date, directCalendar: true });
    invalidate();
  };

  return (
    <div
      className={`calendar-view calendar-without-undated ${embedded ? 'embedded' : ''} `}
      ref={container}
      onContextMenu={event=>{event.preventDefault();event.stopPropagation();const cell=(event.target as HTMLElement).closest<HTMLElement>('[data-calendar-date]');setContext({point:{x:event.clientX,y:event.clientY},date:cell?.dataset.calendarDate??selected??today(zone)});}}
    >
      <div className="calendar-toolbar">
        <h2>{mode==='dayGridMonth'?format(new Date(`${focusDate}T12:00:00`),'yyyy年M月'):title}</h2>
        <div className="calendar-nav">
          <IconButton label={`上一时段 (${displayCombo('[')})`} data-no-tooltip="" onClick={() => navigatePeriod(-1)}><ChevronLeft size={18}/></IconButton>
          <button type="button" className="calendar-today" aria-label="回到今天" data-no-tooltip="" onClick={goToday}>今天</button>
          <IconButton label={`下一时段 (${displayCombo(']')})`} data-no-tooltip="" onClick={() => navigatePeriod(1)}><ChevronRight size={18}/></IconButton>

        </div>
        <span className="spacer" />
        <div className="segmented">
          {[
            ['dayGridMonth', '月'],
            ['timeGridWeek', '周'],
            ['timeGridDay', '日'],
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
          <div className={`calendar-grid ${mode === 'dayGridMonth' ? 'month-calendar-grid' : ''}`} style={{'--calendar-grid-height':(mode==='dayGridMonth'?height-35:height)+'px'} as React.CSSProperties}>
            {mode === 'dayGridMonth' ? <CalendarMonth key={`${focusDate.slice(0,7)}:${viewRevision}`} date={focusDate} today={today(zone)} tasks={query.data??[]} height={height} display={display} showTimes={showTimes} onDate={setSelected} onAddTask={date=>setEntry({date,title:''})}/> : <>
            <FullCalendar
              ref={ref}
              plugins={plugins}
              viewClass="calendar-time-view"
              eventInnerClass="calendar-event-inner"
              dayLaneClass="calendar-time-day-lane"
              dayLaneDidMount={info=>{info.el.dataset.calendarDate=formatInTimeZone(info.date,zone,'yyyy-MM-dd');}}
              tableClass="calendar-time-table"
              dayHeaderRowClass="calendar-day-heading-row"
              dayHeaderDividerClass="calendar-day-heading-divider"
              allDayDividerClass="calendar-all-day-divider"
              slotHeaderInterval="01:00:00"
              slotLaneClass={info=>info.isMinor?'calendar-slot-minor':'calendar-slot-major'}
              slotHeaderClass={info=>`calendar-slot-label ${info.isMinor?'is-minor':'is-major'}`}
              locale={zhCn}
              timeZone={zone}
              initialDate={selected??focusDate}
              initialView={mode}
              firstDay={0}
              headerToolbar={false}
              dayHeaders={mode !== 'dayGridMonth'}
              height={mode === 'dayGridMonth' ? height - 35 : height}
              dayCellClass={(info) =>
                [
                  'a-day-cell',
                  ...(info.isToday ? ['a-today'] : []),
                  ...(info.date.getDay() === 0 || info.date.getDay() === 6
                    ? ['a-weekend']
                    : []),
                ].join(' ')
              }
              dayCellDidMount={info=>{info.el.dataset.calendarDate=formatInTimeZone(info.date,zone,'yyyy-MM-dd');}}
              dayCellTopClass="a-day-top"
              dayCellTopInnerClass="calendar-date-label"
              dayHeaderClass="a-day-header"
              dayHeaderContent={info=><span className="calendar-time-day-heading"><span>{info.weekdayText}</span><span className={`calendar-time-day-number ${info.isToday?'is-today':''}`}>{info.dayNumberText||formatInTimeZone(info.date,zone,'d')}</span></span>}
              dayCellTopContent={(info) => (
                <>
                  {info.date.getDate() === 1 && (
                    <span className="calendar-month-label">{info.date.getMonth() + 1}月</span>
                  )}
                  <span className="calendar-date-value">{info.date.getDate()}</span>
                </>
              )}
              eventClass={(info) =>
                `a-calendar-event ${info.event.allDay?'calendar-all-day-event':'calendar-timed-event'}${
                  query.data?.find((task) => task.id === info.event.id)?.completed
                    ? ' event-completed'
                    : ''
                }`
              }
              eventContent={info=>{const task=query.data?.find(task=>task.id===info.event.id);return task?<CalendarTimeTask task={task} zone={zone} showTimes={showTimes}/>:<span>{info.event.title}</span>;}}
              eventDisplay="block"
              moreLinkClass="a-more-link"
              moreLinkDidMount={info=>{info.el.setAttribute('data-no-tooltip','');info.el.removeAttribute('title');}}
              fixedWeekCount={false}
              dayMaxEvents
              editable
              eventDurationEditable
              dragScroll
              allDaySlot
              nowIndicator
              events={events}
              datesSet={(info) => {
                setTitle(info.view.title);
                const next = {
                  start: info.startStr.slice(0, 10),
                  end: shiftDay(info.endStr.slice(0, 10), -1),
                };
                setFocusDate(value=>value>=next.start&&value<=next.end?value:formatInTimeZone(info.view.currentStart,zone,'yyyy-MM-dd'));
                setRange((old) =>
                  old.start === next.start && old.end === next.end ? old : next,
                );
              }}
              dateClick={(info) => setSelected(info.dateStr.slice(0, 10))}
              eventClick={(info) => {
                // FullCalendar's native delegate can run before the content's React handlers.
                if((info.jsEvent.target as Element|null)?.closest('input[type=checkbox]'))return;
                const task = query.data?.find((item) => item.id === info.event.id);
                if (task) openTask(task);
              }}
              eventDrop={(info) => void move(info)}
              eventResize={(info) => void move(info)}
              moreLinkClick={(info) => {
                setSelected(formatInTimeZone(info.date, zone, 'yyyy-MM-dd'));
                return 'none';
              }}
            /></>}
          </div>
          {selected && mode!=='dayGridMonth' && (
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
      <Modal open={!!entry} onOpenChange={open=>{if(!open)setEntry(null);}} title="新建事项">
        <form onSubmit={event=>{event.preventDefault();if(entry?.title.trim())void run(async()=>{await add(entry.title.trim(),entry.date);setEntry(null);});}}>
          <p className="muted">{entry?.date??'未安排日期'}</p><input autoFocus aria-label="新事项名称" className="context-new-task" value={entry?.title??''} disabled={pending} onChange={event=>setEntry(value=>value?{...value,title:event.target.value}:value)} onKeyDown={event=>{if(event.key==='Enter'&&(event.nativeEvent.isComposing||event.nativeEvent.keyCode===229))event.preventDefault();}}/>
          <footer className="modal-footer"><button type="submit" className="button primary" disabled={pending||!entry?.title.trim()}>创建</button></footer>
        </form>
      </Modal>
      <ContextCard point={context?.point??null} onClose={()=>setContext(null)}><button className="menu-item" onClick={()=>{const date=context?.date??today(zone);setContext(null);void run(async()=>{const plan=await api<{documentId:string}>('ensureDaily',{date});await refresh();navigate({kind:'node',id:plan.documentId});});}}>打开当天计划</button>{onRemove&&<button className="menu-item danger" onClick={()=>{setContext(null);onRemove();}}>删除日历</button>}</ContextCard>
    </div>
  );
}
