import { addDays, format, startOfMonth, startOfWeek, endOfMonth, endOfWeek } from 'date-fns';
import { formatInTimeZone } from 'date-fns-tz';
import type { TaskDTO } from '../../../../../../packages/contracts/index.js';

export type MonthDisplay = 'preview' | 'week';
export function monthWeeks(date:string):string[][] {
 const month=new Date(`${date}T12:00:00`),start=startOfWeek(startOfMonth(month),{weekStartsOn:0}),end=endOfWeek(endOfMonth(month),{weekStartsOn:0});
 const days:string[]=[];for(let day=start;day<=end;day=addDays(day,1))days.push(format(day,'yyyy-MM-dd'));
 return Array.from({length:days.length/7},(_,i)=>days.slice(i*7,i*7+7));
}
/** Timed entries first; untimed entries stay together at the end. Never clone task facts. */
export function tasksByDate<T extends Pick<TaskDTO,'id'|'recordDate'|'scheduledStart'>>(tasks:T[]):Map<string,T[]> {
 const dates=new Map<string,T[]>();
 for(const task of tasks)if(task.recordDate){const list=dates.get(task.recordDate)??[];list.push(task);dates.set(task.recordDate,list);}
 for(const list of dates.values())list.sort((a,b)=>(a.scheduledStart??'9999').localeCompare(b.scheduledStart??'9999')||a.id.localeCompare(b.id));
 return dates;
}
export function previewCount(height:number,total:number):number {
 const capacity=Math.max(0,Math.min(5,Math.floor(height/33)));
 return total>capacity?Math.max(0,Math.min(5,Math.floor((height-22)/33))):capacity;
}
export function taskTime(task:Pick<TaskDTO,'scheduledStart'|'scheduledEnd'|'recordDate'>,zone:string):string {
 if(!task.scheduledStart)return '';
 const start=formatInTimeZone(task.scheduledStart,zone,'HH:mm');if(!task.scheduledEnd)return start;
 const sameDay=formatInTimeZone(task.scheduledEnd,zone,'yyyy-MM-dd')===task.recordDate;
 return `${start}–${formatInTimeZone(task.scheduledEnd,zone,sameDay?'HH:mm':'M/d HH:mm')}`;
}
