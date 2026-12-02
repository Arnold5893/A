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
  FileText,
  Maximize2,
  Minimize2,
  X,
} from 'lucide-react';
import { formatInTimeZone } from 'date-fns-tz';
import { today, shiftDay } from '../../../../../../packages/date/index.js';
import { allTasks, api, invalidate, patchTask, useAction, useApp } from '../../lib/api';
import { ContextCard, type CardPoint } from '../../components/ContextCard';
import { IconButton, LoadState } from '../../components/ui';
import { Kbd, useShortcuts } from '../../lib/shortcuts';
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
  const [full, setFull] = useState(false);
  const [height, setHeight] = useState(embedded ? 450 : 720);
  const { run, pending } = useAction();
  const [context,setContext]=useState<{point:CardPoint;date:string|null}|null>(null);
  const [entry,setEntry]=useState<{date:string|null;title:string}|null>(null);
  const query = useQuery({
    queryKey: ['calendar', range.start, range.end],
    queryFn: () => allTasks('calendar', range),
  });

  useShortcuts({
    '[': () => ref.current?.getApi().prev(),
    ']': () => ref.current?.getApi().next(),
    'Mod+ArrowLeft': () => ref.current?.getApi().prev(),
    'Mod+ArrowRight': () => ref.current?.getApi().next(),
    'Alt+ArrowLeft': () => ref.current?.getApi().prev(),
    'Alt+ArrowRight': () => ref.current?.getApi().next(),
    'T': () => ref.current?.getApi().today(),
    'M': () => {
      setMode('dayGridMonth');
      ref.current?.getApi().changeView('dayGridMonth');
    },
    'W': () => {
      setMode('timeGridWeek');
      ref.current?.getApi().changeView('timeGridWeek');
    },
    'D': () => {
      setMode('timeGridDay');
      ref.current?.getApi().changeView('timeGridDay');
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
        : Math.max(260, Math.min(980, (element.closest('.canvas')?.clientHeight ?? window.innerHeight) - 185));
      setHeight(Math.round(next));
    });
    observer.observe(element);
    const canvas=element.closest('.canvas');if(canvas)observer.observe(canvas);
    return () => observer.disconnect();
  }, [embedded, full, selected]);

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
      className={`calendar-view ${embedded ? 'embedded' : ''} ${full ? 'full-calendar' : ''}`}
      ref={container}
      onContextMenu={event=>{event.preventDefault();event.stopPropagation();const cell=(event.target as HTMLElement).closest<HTMLElement>('[data-calendar-date]');const unassigned=(event.target as HTMLElement).closest('.unscheduled');setContext({point:{x:event.clientX,y:event.clientY},date:unassigned?null:cell?.dataset.calendarDate??selected??today(zone)});}}
    >
      <div className="calendar-toolbar">
        <h2>{title}</h2>
        <div className="calendar-nav">
          <button className="button" title="回到今天 (T)" onClick={() => ref.current?.getApi().today()}>
            今天
            <Kbd spec="T" />
          </button>
          <IconButton label={`上一时段 (${displayCombo('[')})`} onClick={() => ref.current?.getApi().prev()}>
            <ChevronLeft size={18} />
          </IconButton>
          <IconButton label={`下一时段 (${displayCombo(']')})`} onClick={() => ref.current?.getApi().next()}>
            <ChevronRight size={18} />
          </IconButton>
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
              title={`${label}视图 (${key === 'dayGridMonth' ? 'M' : key === 'timeGridWeek' ? 'W' : 'D'})`}
              onClick={() => {
                setMode(key);
                ref.current?.getApi().changeView(key);
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <IconButton label={full ? '退出全屏' : '展开日历'} onClick={() => setFull(!full)}>
          {full ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
        </IconButton>
      </div>
      {query.error ? (
        <LoadState error={query.error} retry={() => void query.refetch()} />
      ) : (
        <div className="calendar-body">
          <div className={`calendar-grid ${mode === 'dayGridMonth' ? 'month-calendar-grid' : ''}`} style={{'--calendar-grid-height':(mode==='dayGridMonth'?height-35:height)+'px'} as React.CSSProperties}>
            {mode === 'dayGridMonth' && (
              <div className="calendar-weekdays" aria-label="星期">
                {['周日', '周一', '周二', '周三', '周四', '周五', '周六'].map(day => (
                  <span key={day}>{day}</span>
                ))}
              </div>
            )}
            <FullCalendar
              ref={ref}
              plugins={plugins}
              locale={zhCn}
              timeZone={zone}
              initialDate={today(zone)}
              initialView="dayGridMonth"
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
              dayCellTopContent={(info) => (
                <>
                  {info.date.getDate() === 1 && (
                    <span className="calendar-month-label">{info.date.getMonth() + 1}月</span>
                  )}
                  <span className="calendar-date-value">{info.date.getDate()}</span>
                </>
              )}
              eventClass={(info) =>
                `a-calendar-event${
                  query.data?.find((task) => task.id === info.event.id)?.completed
                    ? ' event-completed'
                    : ''
                }`
              }
              eventContent={(info) => (
                <span className="calendar-event-content">
                  <FileText size={15} />
                  <span>{info.event.title}</span>
                </span>
              )}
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
                setRange((old) =>
                  old.start === next.start && old.end === next.end ? old : next,
                );
              }}
              dateClick={(info) => setSelected(info.dateStr.slice(0, 10))}
              eventClick={(info) => {
                const task = query.data?.find((item) => item.id === info.event.id);
                if (task) openTask(task);
              }}
              eventDrop={(info) => void move(info)}
              eventResize={(info) => void move(info)}
              moreLinkClick={(info) => {
                setSelected(formatInTimeZone(info.date, zone, 'yyyy-MM-dd'));
                return 'none';
              }}
            />
          </div>
          {selected && (
            <aside className="day-panel">
              <header>
                <strong>{selected}</strong>
                <IconButton label="关闭当天安排" onClick={() => setSelected(null)}>
                  <X size={17} />
                </IconButton>
              </header>
              <button
                className="button subtle"
                onClick={() =>
                  void run(async () => {
                    const plan = await api<{ documentId: string }>('ensureDaily', {
                      date: selected,
                    });
                    await refresh();
                    navigate({ kind: 'node', id: plan.documentId });
                  })
                }
              >
                打开当天计划
              </button>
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
              {entry&&entry.date===selected&&<form onSubmit={event=>{event.preventDefault();if(entry.title.trim())void run(async()=>{await add(entry.title,entry.date);setEntry(null);});}}><input autoFocus aria-label="新事项名称" className="context-new-task" value={entry.title} disabled={pending} onChange={e=>setEntry({...entry,title:e.target.value})} onKeyDown={e=>{if(e.key==='Escape')setEntry(null);if(e.key==='Enter'&&e.nativeEvent.isComposing)e.preventDefault();}}/></form>}
            </aside>
          )}
        </div>
      )}
      <details className="unscheduled">
        <summary>
          未安排日期 <span>{query.data?.filter((task) => !task.recordDate).length ?? 0}</span>
        </summary>
        {query.data
          ?.filter((task) => !task.recordDate)
          .map((task) => (
            <button key={task.id} onClick={() => openTask(task)}>
              {task.title || '未命名事项'}
            </button>
          ))}
        {entry&&entry.date===null&&<form onSubmit={e=>{e.preventDefault();if(entry.title.trim())void run(async()=>{await add(entry.title,null);setEntry(null);});}}><input autoFocus aria-label="新事项名称" className="context-new-task" value={entry.title} onChange={e=>setEntry({...entry,title:e.target.value})} onKeyDown={e=>{if(e.key==='Escape')setEntry(null);if(e.key==='Enter'&&e.nativeEvent.isComposing)e.preventDefault();}}/></form>}
      </details>
      <ContextCard point={context?.point??null} onClose={()=>setContext(null)}><button className="menu-item" onClick={()=>{if(context){if(context.date)setSelected(context.date);else container.current?.querySelector('details.unscheduled')?.setAttribute('open','');setEntry({date:context.date,title:'' });}setContext(null);}}>新建事项</button>{onRemove&&<button className="menu-item danger" onClick={()=>{setContext(null);onRemove();}}>删除日历</button>}</ContextCard>
    </div>
  );
}
