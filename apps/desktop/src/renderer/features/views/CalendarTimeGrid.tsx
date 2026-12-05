import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { formatInTimeZone } from 'date-fns-tz';
import type { TaskDTO } from '../../../../../../packages/contracts/index.js';
import { rescheduleTimestamp, shiftDay, timestamp, today } from '../../../../../../packages/date/index.js';
import { patchTask, useApp } from '../../lib/api';
import { CalendarTimeTask } from './CalendarTimeTask';
import { clockMinute, daySegments, layoutTimeDay, type TimeLabel, type TimeMarker } from './time-grid-layout';
import { taskTime } from './calendar-model';
import '../../calendar-time-grid.css';

type Props={tasks:TaskDTO[];date:string;mode:'day'|'week';zone:string;height:number;hourHeight:number;showTimes:boolean;onDate:(date:string)=>void;onAdd:(date:string,minute:number)=>void};
type Gesture={task:TaskDTO;date:string;pointer:number;x:number;y:number;scroll:number;resize:boolean;active:boolean;targetDate:string;delta:number;valid:boolean};
type Preview={ids:string[];date:string;x:number;y:number;pinned:boolean;group:boolean};
export function timeGridDates(date:string,mode:'day'|'week'){
  const start=mode==='day'?date:shiftDay(date,-new Date(`${date}T12:00:00`).getDay());
  return Array.from({length:mode==='day'?1:7},(_,index)=>shiftDay(start,index));
}
export function CalendarTimeGrid({tasks,date,mode,zone,height,hourHeight,showTimes,onDate,onAdd}:Props){
  const {openTask,notify}=useApp();const root=useRef<HTMLDivElement>(null),scroll=useRef<HTMLDivElement>(null);
  const [columnWidth,setColumnWidth]=useState(mode==='day'?600:130),[dragging,setDragging]=useState(false),[ghost,setGhost]=useState<{x:number;y:number;text:string}|null>(null);
  const [preview,setPreview]=useState<Preview|null>(null);const hoverTimer=useRef<ReturnType<typeof setTimeout>|null>(null),closeTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const gesture=useRef<Gesture|null>(null),suppressClick=useRef(false),pointer=useRef({x:0,y:0});
  const dates=useMemo(()=>timeGridDates(date,mode),[date,mode]);const scale=hourHeight/60;
  const layouts=useMemo(()=>dates.map(day=>({date:day,...layoutTimeDay(daySegments(tasks,day,zone),columnWidth,hourHeight,mode)})),[dates,tasks,zone,columnWidth,hourHeight,mode]);
  const [now,setNow]=useState(()=>new Date());useEffect(()=>{const timer=setInterval(()=>setNow(new Date()),60000);return()=>clearInterval(timer);},[]);
  const clearTimers=()=>{if(hoverTimer.current)clearTimeout(hoverTimer.current);if(closeTimer.current)clearTimeout(closeTimer.current);};
  useEffect(()=>{setPreview(null);clearTimers();},[date,mode]);
  useEffect(()=>()=>clearTimers(),[]);
  useEffect(()=>{const column=root.current?.querySelector('.calendar-time-day-lane');if(!column)return;const observer=new ResizeObserver(()=>{if(!gesture.current?.active)setColumnWidth(column.getBoundingClientRect().width);const element=scroll.current;if(element)root.current?.style.setProperty('--time-scrollbar',`${element.offsetWidth-element.clientWidth}px`);});observer.observe(column);return()=>observer.disconnect();},[mode,dates]);
  useEffect(()=>{if(scroll.current)scroll.current.scrollTop=8*hourHeight;},[date,mode]);
  const previousHour=useRef(hourHeight);
  useEffect(()=>{const element=scroll.current;if(element){element.scrollTop=(element.scrollTop+element.clientHeight/2)/previousHour.current*hourHeight-element.clientHeight/2;}previousHour.current=hourHeight;},[hourHeight]);
  const showPreview=(label:TimeLabel,day:string,element:HTMLElement,pinned=false)=>{
    if(gesture.current?.active)return;clearTimers();const box=element.getBoundingClientRect();
    setPreview({ids:label.items.map(item=>item.task.id),date:day,x:Math.max(8,Math.min(window.innerWidth-348,box.right+8)),y:Math.max(8,Math.min(window.innerHeight-400,box.top)),pinned,group:label.kind==='group'});
  };
  const enter=(label:TimeLabel,day:string,element:HTMLElement)=>{clearTimers();if(preview?.pinned||gesture.current)return;hoverTimer.current=setTimeout(()=>showPreview(label,day,element),300);};
  const leave=()=>{if(hoverTimer.current)clearTimeout(hoverTimer.current);if(!preview?.pinned)closeTimer.current=setTimeout(()=>setPreview(value=>value?.pinned?value:null),220);};
  useEffect(()=>{if(!preview)return;const key=(event:KeyboardEvent)=>{if(event.key==='Escape')setPreview(null);};const outside=(event:PointerEvent)=>{if(!(event.target as Element).closest('.time-grid-preview,.time-label'))setPreview(null);};window.addEventListener('keydown',key);window.addEventListener('pointerdown',outside);return()=>{window.removeEventListener('keydown',key);window.removeEventListener('pointerdown',outside);};},[preview]);
  const startGesture=(event:ReactPointerEvent,marker:TimeMarker,resize=false)=>{
    if(event.button!==0||(event.target as Element).closest('input'))return;
    clearTimers();gesture.current={task:marker.task,date:marker.date,pointer:event.pointerId,x:event.clientX,y:event.clientY,scroll:scroll.current?.scrollTop??0,resize,active:false,targetDate:marker.date,delta:0,valid:false};
  };
  useEffect(()=>{
    let frame:number|undefined;
    const move=(x:number,y:number)=>{
      const g=gesture.current;if(!g)return;
      if(!g.active&&Math.hypot(x-g.x,y-g.y)<5)return;
      g.active=true;setDragging(true);setPreview(null);clearTimers();
      const column=document.elementsFromPoint(x,y).map(element=>element.closest<HTMLElement>('.calendar-time-day-lane')).find(element=>element&&root.current?.contains(element));
      g.valid=!!column;if(!column)return;g.targetDate=column.dataset.calendarDate!;
      g.delta=Math.round((y-g.y+(scroll.current?.scrollTop??0)-g.scroll)/scale);
      const original=Date.parse(g.task.scheduledStart!);const end=g.task.scheduledEnd?Date.parse(g.task.scheduledEnd):original+30*60000;
      const start=g.resize?original:Date.parse(rescheduleTimestamp(g.task.scheduledStart!,g.date,g.targetDate,zone))+g.delta*60000;
      const finish=g.resize?Math.max(original+60000,end+g.delta*60000):start+(end-original);
      setGhost({x:Math.max(8,Math.min(window.innerWidth-300,x+14)),y:Math.max(8,Math.min(window.innerHeight-70,y+14)),text:`${g.task.title} · ${formatInTimeZone(start,zone,'M/d HH:mm')}–${g.task.scheduledEnd?formatInTimeZone(finish,zone,'M/d HH:mm'):'未设结束'}`});
    };
    const autoScroll=()=>{const g=gesture.current,element=scroll.current;if(!g?.active||!element){frame=undefined;return;}const rect=element.getBoundingClientRect(),y=pointer.current.y;if(y>rect.top-12&&y<rect.bottom+12){const speed=y<rect.top+30?-10:y>rect.bottom-30?10:0;if(speed){element.scrollTop+=speed;move(pointer.current.x,y);}}frame=requestAnimationFrame(autoScroll);};
    const onMove=(event:PointerEvent)=>{if(gesture.current?.pointer!==event.pointerId)return;pointer.current={x:event.clientX,y:event.clientY};move(event.clientX,event.clientY);if(gesture.current?.active){event.preventDefault();if(frame===undefined)frame=requestAnimationFrame(autoScroll);}};
    const end=(cancel=false)=>{
      const g=gesture.current;if(!g)return;gesture.current=null;setDragging(false);setGhost(null);if(frame!==undefined)cancelAnimationFrame(frame);frame=undefined;
      if(!g.active)return;suppressClick.current=true;setTimeout(()=>{suppressClick.current=false;},100);
      if(cancel||!g.valid)return;
      const start=Date.parse(g.task.scheduledStart!),end=g.task.scheduledEnd?Date.parse(g.task.scheduledEnd):start+30*60000;
      const next=g.resize?start:Date.parse(rescheduleTimestamp(g.task.scheduledStart!,g.date,g.targetDate,zone))+g.delta*60000;
      const finish=g.resize?Math.max(start+60000,end+g.delta*60000):next+end-start;
      void patchTask(g.task,{recordDate:formatInTimeZone(next,zone,'yyyy-MM-dd'),scheduledStart:new Date(next).toISOString(),scheduledEnd:g.task.scheduledEnd?new Date(finish).toISOString():null}).catch(error=>notify(error.message));
    };
    const onUp=()=>end(),onCancel=()=>end(true),onKey=(event:KeyboardEvent)=>{if(event.key==='Escape')end(true);};
    window.addEventListener('pointermove',onMove,{passive:false});window.addEventListener('pointerup',onUp);window.addEventListener('pointercancel',onCancel);window.addEventListener('keydown',onKey);
    return()=>{window.removeEventListener('pointermove',onMove);window.removeEventListener('pointerup',onUp);window.removeEventListener('pointercancel',onCancel);window.removeEventListener('keydown',onKey);if(frame!==undefined)cancelAnimationFrame(frame);};
  },[scale,zone,notify]);
  const todayDate=today(zone),nowMinute=Number(formatInTimeZone(now,zone,'H'))*60+Number(formatInTimeZone(now,zone,'m'));
  const previewTasks=preview?preview.ids.map(id=>tasks.find(task=>task.id===id)).filter((task):task is TaskDTO=>!!task):[];
  return <div ref={root} className={`time-grid ${mode}-mode ${dragging?'is-dragging':''}`} style={{height,'--time-hour':`${hourHeight}px`} as React.CSSProperties}>
    <div className="time-grid-head"><div className="time-grid-gutter"/>{dates.map(day=><button key={day} className="a-day-header" data-calendar-date={day} onClick={()=>onDate(day)}><span className="calendar-time-day-heading"><span>{['周日','周一','周二','周三','周四','周五','周六'][new Date(`${day}T12:00:00`).getDay()]}</span><span className={`calendar-time-day-number ${day===todayDate?'is-today':''}`}>{Number(day.slice(-2))}</span></span></button>)}</div>
    <div className="time-grid-untimed"><span className="time-grid-gutter">无具体<br/>时间</span>{dates.map(day=><div key={day} className="time-grid-untimed-day" data-calendar-date={day}>{tasks.filter(task=>task.recordDate===day&&!task.scheduledStart).map(task=><div key={task.id} role="button" tabIndex={0} draggable data-task-id={task.id} className={`a-calendar-event calendar-all-day-event ${task.completed?'event-completed':''}`} onDragStart={event=>event.dataTransfer.setData('application/a-time-task',task.id)} onClick={event=>{if(!(event.target as Element).closest('input'))openTask(task);}} onKeyDown={event=>{if(event.key==='Enter')openTask(task);}}><CalendarTimeTask task={task} zone={zone} showTimes={showTimes}/></div>)}</div>)}</div>
    <div className="time-grid-scroll" ref={scroll} onScroll={()=>{if(!preview?.pinned)setPreview(null);}}><div className="time-grid-timeline" style={{height:24*hourHeight}}>
      <div className="time-grid-ruler">{Array.from({length:24},(_,hour)=><div key={hour} className="calendar-slot-label is-major" style={{top:hour*hourHeight}}>{clockMinute(hour*60)}</div>)}</div>
      <div className="time-grid-columns">{layouts.map(layout=><div key={layout.date} data-calendar-date={layout.date} className={`calendar-time-day-lane ${[0,6].includes(new Date(`${layout.date}T12:00:00`).getDay())?'a-weekend':''}`} onDoubleClick={event=>{if((event.target as Element).closest('.time-label'))return;const rect=event.currentTarget.getBoundingClientRect();onAdd(layout.date,Math.max(0,Math.min(1439,Math.round((event.clientY-rect.top)/scale))));}} onDragOver={event=>{if(event.dataTransfer.types.includes('application/a-time-task'))event.preventDefault();}} onDrop={event=>{const task=tasks.find(item=>item.id===event.dataTransfer.getData('application/a-time-task'));if(!task)return;event.preventDefault();const minute=Math.max(0,Math.min(1439,Math.round((event.clientY-event.currentTarget.getBoundingClientRect().top)/scale))),start=timestamp(layout.date,clockMinute(minute),zone);void patchTask(task,{recordDate:layout.date,scheduledStart:start,scheduledEnd:new Date(Date.parse(start)+30*60000).toISOString()}).catch(error=>notify(error.message));}}>
        {Array.from({length:48},(_,slot)=><div key={slot} className={slot%2?'calendar-slot-minor':'calendar-slot-major'} style={{top:slot*hourHeight/2}}/>)}
        {layout.markers.map(marker=><span key={marker.task.id} className={`time-real-marker ${marker.task.completed?'is-completed':''}`} data-task-id={marker.task.id} data-start-minute={marker.start} data-end-minute={marker.end} style={{top:marker.top,height:marker.task.scheduledEnd?marker.height:3,left:marker.left}}/>) }
        {layout.labels.map(label=>{
          const item=label.items[0],task=item.task,group=label.kind==='group',compact=label.kind==='compact',from=Math.min(...label.items.map(i=>i.start)),to=Math.max(...label.items.map(i=>i.end));
          return <div key={label.key}>
            {(compact||group)&&label.items.map(marker=><svg key={marker.task.id} className="time-label-connector" width={columnWidth} height={24*hourHeight} aria-hidden="true"><path d={`M ${marker.left+3} ${marker.top+marker.height/2} H ${label.left-3} V ${label.top+Math.min(13,label.height/2)} H ${label.left}`}/></svg>)}
            <div data-no-tooltip="" className={`time-label a-calendar-event calendar-timed-event is-${label.kind} ${!group&&task.completed?'event-completed':''}`} data-task-id={group?undefined:task.id} data-event-count={label.items.length} data-label-start={item.start} role="button" tabIndex={0} aria-label={group?`${clockMinute(from)}–${clockMinute(to)} · ${label.items.length}项`:`${task.title}，${taskTime(task,zone)}`} style={label.hitBounds} onPointerDown={event=>{if(!group)startGesture(event,item,!!(event.target as Element).closest('.time-duration-handle'));}} onPointerEnter={event=>enter(label,layout.date,event.currentTarget)} onPointerLeave={leave} onClick={event=>{if(suppressClick.current||(event.target as Element).closest('input'))return;if(group)showPreview(label,layout.date,event.currentTarget,true);else{setPreview(null);openTask(task);}}} onKeyDown={event=>{if(event.key==='Enter'||event.key===' '){if((event.target as Element).closest('input'))return;event.preventDefault();if(group)showPreview(label,layout.date,event.currentTarget,true);else openTask(task);}}}>
              {group?<><span>{clockMinute(from)}–{clockMinute(to)}</span><strong>{label.items.length}项</strong><small>展开</small></>:<>
                <div className="time-label-content" style={{maxHeight:label.textBounds.height}}><div className="time-label-title-row">{label.kind==='full'&&label.width>=100&&<input type="checkbox" aria-label={`完成 ${task.title}`} checked={!!task.completed} onPointerDown={event=>event.stopPropagation()} onClick={event=>event.stopPropagation()} onChange={event=>void patchTask(task,{completed:event.target.checked}).catch(error=>notify(error.message))}/>}<span className="calendar-time-task-title">{task.title||'未命名事项'}</span>{compact&&mode==='day'&&<small>{task.scheduledEnd?`${Math.max(1,Math.round((Date.parse(task.scheduledEnd)-Date.parse(task.scheduledStart!))/60000))}分钟`:'未设结束'}</small>}</div>
                {label.kind==='full'&&showTimes&&<time>{clockMinute(item.start)}–{clockMinute(item.end)}</time>}
                </div>
                {!compact&&label.height>=36&&<span className="time-duration-handle" aria-label="拖动调整结束时间"/>}
              </>}
            </div>
          </div>;
        })}
        {layout.date===todayDate&&<div className="time-now-line" style={{top:nowMinute*scale}}/>}
      </div>)}</div>
    </div></div>
    <div className="time-grid-legend"><span><i/>准确时间</span><span>双击空白新增 · 拖动标签改期</span></div>
    {ghost&&createPortal(<div className="time-drag-ghost" style={{left:ghost.x,top:ghost.y}}>{ghost.text}</div>,document.body)}
    {preview&&previewTasks.length>0&&createPortal(<aside role="dialog" aria-label={preview.group?'局部事项组':'事项预览'} className="time-grid-preview" style={{left:preview.x,top:preview.y}} onPointerEnter={clearTimers} onPointerLeave={leave} onFocusCapture={event=>{if((event.target as Element).matches('input,textarea,select'))setPreview(value=>value?{...value,pinned:true}:value);}}>
      <header><strong>{preview.group?`${preview.date} · ${previewTasks.length}项`:previewTasks[0].title}</strong><button aria-label="保持展开" aria-pressed={preview.pinned} onClick={()=>setPreview(value=>value?{...value,pinned:!value.pinned}:value)}>固定</button><button aria-label="关闭浮层" onClick={()=>setPreview(null)}>×</button></header>
      <div className="time-preview-list">{previewTasks.map(task=><div key={task.id} className={task.completed?'is-completed':''}><input type="checkbox" aria-label={`完成 ${task.title}`} checked={!!task.completed} onChange={event=>void patchTask(task,{completed:event.target.checked}).catch(error=>notify(error.message))}/><button onClick={()=>{setPreview(null);openTask(task);}}><span>{task.title}</span><time>{formatInTimeZone(task.scheduledStart!,zone,'M/d HH:mm')}–{task.scheduledEnd?formatInTimeZone(task.scheduledEnd,zone,'M/d HH:mm'):'未设结束'} · {task.scheduledEnd?Math.round((Date.parse(task.scheduledEnd)-Date.parse(task.scheduledStart!))/60000):'—'}分钟</time></button></div>)}</div>
    </aside>,document.body)}
  </div>;
}
