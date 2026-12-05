import { useEffect, useLayoutEffect, useMemo, useRef, useState, useId } from 'react';
import { createPortal } from 'react-dom';
import { format } from 'date-fns';
import { X } from 'lucide-react';
import type { TaskDTO } from '../../../../../../packages/contracts/index.js';
import { patchTask, useApp } from '../../lib/api';
import { IconButton } from '../../components/ui';
import '../../calendar-month.css';
import { monthWeeks, previewCount, tasksByDate, taskTime, type MonthDisplay } from './calendar-model';

type Preview = { date:string; anchor:HTMLElement; pinned:boolean };
type Props = {
 date:string; today:string; tasks:TaskDTO[]; height:number; display:MonthDisplay;showTimes:boolean;
 onDate:(date:string)=>void; onAddTask:(date:string)=>void;
};

function TaskRow({task,zone,full=false,titleTooltip=false,showTimes,onOpen,onInteract,onDragStart,onDragEnd}:{
 task:TaskDTO;zone:string;full?:boolean;titleTooltip?:boolean;showTimes:boolean;onOpen:()=>void;onInteract?:()=>void;
 onDragStart?:(event:React.DragEvent,task:TaskDTO)=>void;onDragEnd?:()=>void;
}) {
 const {notify}=useApp();const [busy,setBusy]=useState(false);
 const time=showTimes?taskTime(task,zone):'';
 return <div className={`month-task ${task.completed?'is-complete':''} ${full?'is-full':''}`} data-task-id={task.id}
  draggable={!!onDragStart&&!busy} onDragStart={event=>onDragStart?.(event,task)} onDragEnd={onDragEnd}>
  <input type="checkbox" aria-label={`完成 ${task.title}`} checked={!!task.completed} disabled={busy}
   onPointerDown={onInteract} onChange={async event=>{onInteract?.();setBusy(true);try{await patchTask(task,{completed:event.target.checked});}catch(error){notify((error as Error).message);}finally{setBusy(false);}}}/>
  <button type="button" className="month-task-title" data-tooltip-overflow={titleTooltip?'':undefined} title={titleTooltip?task.title:undefined} data-tooltip={titleTooltip?task.title:undefined} data-no-tooltip={titleTooltip?undefined:''} onClick={event=>{event.stopPropagation();onInteract?.();onOpen();}}>
   {time&&<time>{time}</time>}<span>{task.title}</span>{task.habitId&&<span className="month-habit-label" aria-label="习惯事项">习惯</span>}
  </button>
 </div>;
}

function DayCell({date,today,month,tasks,expanded,selected,onActivate,onHover,onLeave,onDrop,onDragStart,onDragEnd,zone,dragging,onOpen,hoverTitles,showTimes,onAddTask}:{
 date:string;today:string;month:string;tasks:TaskDTO[];expanded:boolean;selected:boolean;zone:string;dragging:boolean;hoverTitles:boolean;showTimes:boolean;onAddTask:(date:string)=>void;
 onActivate:(date:string,anchor:HTMLElement)=>void;onHover:(date:string,anchor:HTMLElement)=>void;onLeave:()=>void;
 onDrop:(date:string)=>void;onDragStart:(event:React.DragEvent,task:TaskDTO)=>void;onDragEnd:()=>void;onOpen:(task:TaskDTO)=>void;
}) {
 const list=useRef<HTMLDivElement>(null),cell=useRef<HTMLDivElement>(null);
 const [available,setAvailable]=useState(96),[over,setOver]=useState(false);
 useLayoutEffect(()=>{const element=list.current;if(!element)return;const observer=new ResizeObserver(()=>setAvailable(element.clientHeight));observer.observe(element);setAvailable(element.clientHeight);return()=>observer.disconnect();},[]);
 const count=expanded?tasks.length:previewCount(available,tasks.length);
 const visible=tasks.slice(0,count),remaining=tasks.length-visible.length;
 const day=new Date(`${date}T12:00:00`),weekend=day.getDay()===0||day.getDay()===6;
 const activate=()=>{if(!dragging&&cell.current)onActivate(date,cell.current);};
 return <div ref={cell} role="gridcell" tabIndex={0} aria-label={`${date}，${tasks.length}项`} aria-selected={selected}
  data-calendar-date={date} className={`month-day a-day-cell ${weekend?'a-weekend':''} ${date.slice(0,7)!==month?'is-other-month':''} ${selected?'is-selected':''} ${over?'is-drop-target':''}`}
  onClick={event=>{if(!(event.target as Element).closest('button,input,.month-task'))activate();}}
  onKeyDown={event=>{if(event.target===event.currentTarget&&(event.key==='Enter'||event.key===' ')){event.preventDefault();activate();}}}
  onDragOver={event=>{if(dragging||event.dataTransfer.types.includes('application/a-calendar-task')){event.preventDefault();event.dataTransfer.dropEffect='move';setOver(true);}}}
  onDragLeave={event=>{if(!event.currentTarget.contains(event.relatedTarget as Node))setOver(false);}}
  onDrop={event=>{if(dragging||event.dataTransfer.types.includes('application/a-calendar-task')){event.preventDefault();event.stopPropagation();setOver(false);onDrop(date);}}}>
  <div className="month-date-header"><button type="button" aria-label={`查看 ${date}`} className={`month-date ${date===today?'is-today':''}`} onClick={activate}>
   {day.getDate()===1&&<span className="month-label">{day.getMonth()+1}月</span>}{day.getDate()}
  </button></div>
  <div ref={list} className={`month-items ${expanded?'is-expanded':''}`} data-preview-date={date}
   onPointerEnter={()=>{if(cell.current)onHover(date,cell.current);}} onPointerLeave={onLeave}>
   {visible.map((task,index)=><div key={task.id} className={!task.scheduledStart&&(index===0||visible[index-1].scheduledStart)?'month-untimed-start':''} data-time-group={task.scheduledStart?'timed':'untimed'}>
    <TaskRow task={task} zone={zone} showTimes={showTimes} full={expanded&&selected} titleTooltip={hoverTitles} onOpen={()=>onOpen(task)} onDragStart={onDragStart} onDragEnd={onDragEnd}/>
   </div>)}
   {remaining>0&&<button type="button" className="month-more" aria-label={`查看 ${date} 全部 ${tasks.length} 项`} onClick={activate}>＋{remaining}</button>}
  </div>
  {expanded&&selected&&<button type="button" className="month-day-add" onClick={()=>onAddTask(date)}>新增事项</button>}
 </div>;
}

function DayPreview({preview,tasks,zone,onClose,onPin,onEnter,onLeave,onOpen,onAddTask,onDragStart,onDragEnd,hidden,showTimes}:{
 hidden:boolean;showTimes:boolean;preview:Preview;tasks:TaskDTO[];zone:string;onClose:()=>void;onPin:()=>void;onEnter:()=>void;onLeave:()=>void;
 onOpen:(task:TaskDTO)=>void;onAddTask:()=>void;onDragStart:(event:React.DragEvent,task:TaskDTO)=>void;onDragEnd:()=>void;
}) {
 const ref=useRef<HTMLDivElement>(null),[position,setPosition]=useState<{left:number;top:number}|null>(null);
 useLayoutEffect(()=>{
  const update=()=>{const anchor=preview.anchor.getBoundingClientRect(),box=ref.current?.getBoundingClientRect();if(!box)return;
   const right=anchor.right+8,left=right+box.width<=innerWidth-12?right:anchor.left-box.width-8;
   setPosition({left:Math.max(12,Math.min(left,innerWidth-box.width-12)),top:Math.max(12,Math.min(anchor.top,innerHeight-box.height-12))});};
  update();const observer=new ResizeObserver(update);if(ref.current)observer.observe(ref.current);
  window.addEventListener('resize',update);window.addEventListener('scroll',update,true);
  return()=>{observer.disconnect();window.removeEventListener('resize',update);window.removeEventListener('scroll',update,true);};
 },[preview.anchor,tasks.length]);
 const timed=tasks.filter(task=>task.scheduledStart),untimed=tasks.filter(task=>!task.scheduledStart);
 return createPortal(<section ref={ref} className="calendar-day-preview" role="dialog" aria-label={`${preview.date} 当天事项`} aria-hidden={hidden} data-pinned={preview.pinned} data-calendar-date={preview.date}
  style={{left:position?.left??0,top:position?.top??0,visibility:position&&!hidden?'visible':'hidden'}} onPointerEnter={onEnter} onPointerLeave={onLeave} onFocusCapture={onPin}>
  <header><strong>{format(new Date(`${preview.date}T12:00:00`),'M月d日')}　周{'日一二三四五六'[new Date(`${preview.date}T12:00:00`).getDay()]}</strong><small>{tasks.length} 项</small>
   <IconButton label="关闭当天清单" data-no-tooltip="" onClick={onClose}><X size={16}/></IconButton>
  </header>
  <div className="calendar-preview-list">
   {timed.map(task=><TaskRow key={task.id} task={task} zone={zone} showTimes={showTimes} full onInteract={onPin} onOpen={()=>onOpen(task)} onDragStart={onDragStart} onDragEnd={onDragEnd}/>)}
   {untimed.length>0&&<div className="preview-untimed"><small>无具体时间</small>{untimed.map(task=><TaskRow key={task.id} task={task} zone={zone} showTimes={showTimes} full onInteract={onPin} onOpen={()=>onOpen(task)} onDragStart={onDragStart} onDragEnd={onDragEnd}/>)}</div>}
   {!tasks.length&&<p className="calendar-day-empty">当天没有事项</p>}
  </div>
  <footer><button type="button" onClick={onAddTask}>新增事项</button></footer>
 </section>,document.body);
}

export function CalendarMonth({date,today,tasks,height,display,showTimes,onDate,onAddTask}:Props) {
 const {bootstrap,openTask,notify}=useApp();const zone=bootstrap.user.timezone;
 const weeks=useMemo(()=>monthWeeks(date),[date]),byDate=useMemo(()=>tasksByDate(tasks),[tasks]);
 const [selected,setSelected]=useState<string|null>(null),[preview,setPreview]=useState<Preview|null>(null),[dragging,setDragging]=useState(false);
 const instance=useId();
 const previewRef=useRef(preview);previewRef.current=preview;
 const dragLayout=useRef<{row:number;expanded:number}|null>(null);
 const rowHeight=Math.max(164,Math.min(230,Math.floor((height-35)/weeks.length)));
 const expandedHeight=Math.min(410,Math.max(270,42+(byDate.get(selected??'')?.length??0)*33));
 const dragged=useRef<TaskDTO|null>(null),moving=useRef(false),showTimer=useRef<ReturnType<typeof setTimeout>|null>(null),closeTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
 const cancelTimers=()=>{if(showTimer.current)clearTimeout(showTimer.current);if(closeTimer.current)clearTimeout(closeTimer.current);};
 const close=()=>{cancelTimers();const current=previewRef.current;if(current?.anchor.isConnected&&(document.activeElement as Element|null)?.closest('.calendar-day-preview'))current.anchor.focus({preventScroll:true});setPreview(null);};
 const openPreview=(value:Preview)=>{window.dispatchEvent(new CustomEvent('a:calendar-preview-open',{detail:instance}));setPreview(value);};
 const pin=()=>{cancelTimers();setPreview(current=>current?{...current,pinned:true}:current);};
 const editing=()=>!!document.querySelector('.task-detail,[role="dialog"][data-state="open"],.context-card,.popover[data-state="open"]');
 const leave=()=>{cancelTimers();if(!previewRef.current?.pinned)closeTimer.current=setTimeout(()=>{if(!editing())setPreview(null);},240);};
 const hover=(day:string,anchor:HTMLElement)=>{
  if(display!=='preview'||dragging||previewRef.current?.pinned)return;cancelTimers();
  if(previewRef.current?.date===day)return;
  showTimer.current=setTimeout(()=>openPreview({date:day,anchor,pinned:false}),350);
 };
 const activate=(day:string,anchor:HTMLElement)=>{
  if(dragging)return;cancelTimers();onDate(day);
  if(display==='week'){setSelected(current=>current===day?null:day);close();}
  else openPreview({date:day,anchor,pinned:true});
 };
 useEffect(()=>{setSelected(null);close();return cancelTimers;},[date,display]); // reset transient layout when navigating
 useEffect(()=>{
  const otherPreview=(event:Event)=>{if((event as CustomEvent<string>).detail!==instance)close();};
  window.addEventListener('a:calendar-preview-open',otherPreview);
  const outside=(event:PointerEvent)=>{
   const target=event.target as Element;
   if(target.closest('.calendar-day-preview,.month-day,.task-detail,.detail-scrim,.context-card,.popover,[role=dialog]')||editing())return;
   close();
  };
  const key=(event:KeyboardEvent)=>{
   if(event.key!=='Escape'||event.isComposing||editing())return;
   if(previewRef.current||selected){event.preventDefault();event.stopPropagation();close();setSelected(null);}
  };
  window.addEventListener('pointerdown',outside);window.addEventListener('keydown',key,true);
  return()=>{window.removeEventListener('a:calendar-preview-open',otherPreview);window.removeEventListener('pointerdown',outside);window.removeEventListener('keydown',key,true);};
 },[selected,instance]);
 const beginDrag=(event:React.DragEvent,task:TaskDTO)=>{
  if(moving.current){event.preventDefault();return;}
  dragLayout.current={row:rowHeight,expanded:expandedHeight};
  dragged.current=task;event.dataTransfer.setData('application/a-calendar-task',task.id);event.dataTransfer.effectAllowed='move';setDragging(true);cancelTimers();
 };
 const endDrag=()=>{dragged.current=null;setDragging(false);close();};
 const drop=async(day:string)=>{
  const task=dragged.current;endDrag();if(!task||moving.current||task.recordDate===day)return;
  moving.current=true;try{await patchTask(task,{recordDate:day});}catch(error){notify((error as Error).message);}finally{moving.current=false;}
 };
 return <div className="compact-month" data-month-display={display}>
  <div className="calendar-weekdays" aria-label="星期">{'日一二三四五六'.split('').map(day=><span key={day}>周{day}</span>)}</div>
  <div className="month-weeks" role="grid" aria-label="月历">
   {weeks.map(week=>{
    const expanded=display==='week'&&!!selected&&week.includes(selected);
    return <div key={week[0]} role="row" className={`month-week ${expanded?'is-expanded':''}`} style={{height:expanded?(dragging?dragLayout.current?.expanded??expandedHeight:expandedHeight):(dragging?dragLayout.current?.row??rowHeight:rowHeight)}}>
     {week.map(day=><DayCell key={day} date={day} today={today} month={date.slice(0,7)} tasks={byDate.get(day)??[]} zone={zone}
      onAddTask={onAddTask} showTimes={showTimes} hoverTitles={display==='week'} expanded={expanded} selected={expanded&&selected===day} dragging={dragging}
      onActivate={activate} onHover={hover} onLeave={leave} onDrop={day=>void drop(day)} onDragStart={beginDrag} onDragEnd={endDrag}
      onOpen={task=>{if(previewRef.current)pin();openTask(task);}}/>)}
    </div>;
   })}
  </div>
  {preview&&display==='preview'&&<DayPreview showTimes={showTimes} hidden={dragging} preview={preview} tasks={byDate.get(preview.date)??[]} zone={zone} onClose={close} onPin={pin}
   onEnter={cancelTimers} onLeave={leave} onOpen={task=>{pin();openTask(task);}} onAddTask={()=>{pin();onAddTask(preview.date);}}
   onDragStart={beginDrag} onDragEnd={endDrag}/>}
 </div>;
}
