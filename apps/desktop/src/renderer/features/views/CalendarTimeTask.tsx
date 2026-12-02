import { useState } from 'react';
import type { TaskDTO } from '../../../../../../packages/contracts/index.js';
import { patchTask, useApp } from '../../lib/api';
import { taskTime } from './calendar-model';

/** The checkbox changes the shared task; the surrounding event retains Calendar's click/drag behavior. */
export function CalendarTimeTask({task,zone,showTimes}:{task:TaskDTO;zone:string;showTimes:boolean}) {
 const {notify}=useApp();const [busy,setBusy]=useState(false);
 const time=showTimes?taskTime(task,zone):'';
 return <span className="calendar-time-task">
  <input type="checkbox" aria-label={`完成 ${task.title}`} checked={!!task.completed} disabled={busy}
   onKeyDown={event=>{if(event.key===' '||event.key==='Enter')event.stopPropagation();}}
   onPointerDown={event=>event.stopPropagation()} onMouseDown={event=>event.stopPropagation()} onClick={event=>event.stopPropagation()}
   onChange={async event=>{const completed=event.target.checked;setBusy(true);try{await patchTask(task,{completed});}catch(error){notify((error as Error).message);}finally{setBusy(false);}}}/>
  {time&&<time>{time}</time>}
  <span className="calendar-time-task-title">{task.title}</span>
 </span>;
}
