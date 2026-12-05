import { formatInTimeZone } from 'date-fns-tz';
import { shiftDay, timestamp } from '../../../../../../packages/date/index.js';
import type { TaskDTO } from '../../../../../../packages/contracts/index.js';

export type TimeSegment = { task: TaskDTO; date: string; start: number; end: number };
export type TimeMarker = TimeSegment & { top: number; height: number; left: number; lane: number; lanes: number };
export type TimeLabel = { key: string; items: TimeMarker[]; top: number; left: number; width: number; height: number; kind: 'full'|'line'|'compact'|'group' };
const minute = (stamp: string, zone: string) => Number(formatInTimeZone(stamp,zone,'H'))*60+Number(formatInTimeZone(stamp,zone,'m'))+Number(formatInTimeZone(stamp,zone,'s'))/60;
export function daySegments(tasks: TaskDTO[], date: string, zone: string): TimeSegment[] {
  const dayStart=Date.parse(timestamp(date,'00:00',zone)),dayEnd=Date.parse(timestamp(shiftDay(date,1),'00:00',zone));
  return tasks.flatMap(task=>{
    if(!task.scheduledStart)return [];
    const start=Date.parse(task.scheduledStart),end=task.scheduledEnd?Date.parse(task.scheduledEnd):start;
    if(start>=dayEnd||(task.scheduledEnd?end<=dayStart:start<dayStart)||end<start||task.scheduledEnd&&end===start)return [];
    return [{task,date,start:start<=dayStart?0:minute(task.scheduledStart,zone),end:end>=dayEnd?1440:minute(new Date(end).toISOString(),zone)}];
  }).filter(item=>item.end>=item.start).sort((a,b)=>a.start-b.start||a.end-b.end||a.task.id.localeCompare(b.task.id));
}
const intersects=(a:TimeLabel,b:TimeLabel)=>a.left<b.left+b.width+4&&a.left+a.width+4>b.left&&a.top<b.top+b.height+4&&a.top+a.height+4>b.top;

/** Time lanes use half-open real intervals. Text and hit boxes never change these intervals. */
export function layoutTimeDay(segments:TimeSegment[],width:number,hourHeight:number,mode:'day'|'week') {
  const scale=hourHeight/60,markers:TimeMarker[]=[],labels:TimeLabel[]=[];
  const sorted=[...segments].sort((a,b)=>a.start-b.start||a.end-b.end||a.task.id.localeCompare(b.task.id));
  const components:TimeSegment[][]=[];let edge=-1;
  for(const item of sorted){if(item.start>=edge){components.push([]);edge=-1;}components.at(-1)!.push(item);edge=Math.max(edge,item.end);}
  for(const component of components){
    const ends:number[]=[],items:TimeMarker[]=[];
    for(const item of component){let lane=ends.findIndex(end=>end<=item.start);if(lane<0)lane=ends.length;ends[lane]=item.end;items.push({...item,top:item.start*scale,height:(item.end-item.start)*scale,left:0,lane,lanes:0});}
    const laneWidth=(width-12)/ends.length;
    for(const item of items){item.lanes=ends.length;item.left=5+item.lane*laneWidth;markers.push(item);}
    if(laneWidth<72&&items.length>1){labels.push({key:items.map(i=>i.task.id).join(':'),items,top:items[0].top,left:12,width:Math.max(30,Math.min(width-18,mode==='day'?350:width-18)),height:28,kind:'group'});continue;}
    for(const item of items){const height=item.height;labels.push({key:item.task.id,items:[item],top:item.top,left:item.left+7,width:Math.max(24,Math.min(laneWidth-10,mode==='day'?360:laneWidth)),height:height>=24?height:26,kind:height>=48?'full':height>=24?'line':'compact'});}
  }
  // Place readable blocks first; then allow small labels to move horizontally before vertically.
  const placed=labels.filter(label=>label.kind==='full'||label.kind==='line');
  const floating=labels.filter(label=>label.kind==='compact'||label.kind==='group').sort((a,b)=>a.top-b.top||a.key.localeCompare(b.key));
  const place=(label:TimeLabel):TimeLabel|undefined=>{
    const anchor=Math.min(label.top,1440*scale-label.height),xs=[label.left];
    if(label.items[0].lanes===1){label.width=Math.max(30,Math.min(mode==='day'?280:140,width-20));for(let x=12;x+label.width<=width-4;x+=label.width+6)if(!xs.includes(x))xs.push(x);}
    // Candidate edges come from actual display rectangles, not arbitrary minute rounding.
    const ys=[anchor,...placed.map(other=>other.top+other.height+4).filter(y=>y>=anchor&&y<=anchor+60&&y+label.height<=1440*scale)].sort((a,b)=>a-b);
    for(const top of ys)for(const left of xs){const candidate={...label,left,top};if(!placed.some(other=>intersects(candidate,other)))return candidate;}
  };
  for(const label of floating){
    const found=place(label);
    if(found){placed.push(found);continue;}
    // Only the local collision neighbourhood becomes a group. Preserve every real marker.
    const group:TimeLabel={...label,items:[...label.items],kind:'group',height:28,left:12,width:Math.max(30,Math.min(width-18,mode==='day'?350:width-18))};
    for(let index=placed.length-1;index>=0;index--){const other=placed[index];if(['compact','group'].includes(other.kind)&&Math.abs(other.items[0].start-label.items[0].start)<=15){group.items.push(...other.items);placed.splice(index,1);}}
    group.top=Math.min(...group.items.map(item=>item.top));
    const groupedPosition=place(group);
    if(groupedPosition){groupedPosition.items.sort((a,b)=>a.start-b.start||a.task.id.localeCompare(b.task.id));groupedPosition.key=groupedPosition.items.map(item=>item.task.id).join(':');placed.push(groupedPosition);continue;}
    let changed=true;
    while(changed){changed=false;for(let index=placed.length-1;index>=0;index--){const other=placed[index];if(intersects(group,other)){group.items.push(...other.items);group.top=Math.min(...group.items.map(item=>item.top));placed.splice(index,1);changed=true;}}}
    group.items.sort((a,b)=>a.start-b.start||a.task.id.localeCompare(b.task.id));group.key=group.items.map(i=>i.task.id).join(':');placed.push(group);
  }
  for(const label of placed)if(label.kind==='compact'&&label.items[0].lanes===1)label.items[0].left=label.left-7;
  return {markers,labels:placed.sort((a,b)=>a.top-b.top||a.key.localeCompare(b.key)).map(label=>({
    ...label,
    textBounds:{left:label.left+6,top:label.top+(label.kind==='full'?5:3),width:Math.max(0,label.width-12),height:Math.min(label.kind==='full'?37:20,label.height-(label.kind==='full'?10:6))},
    hitBounds:{left:label.left,top:label.top,width:label.width,height:label.height},
  }))};
}
export const clockMinute=(value:number)=>value===1440?'24:00':`${String(Math.floor(value/60)).padStart(2,'0')}:${String(Math.floor(value%60)).padStart(2,'0')}`;
