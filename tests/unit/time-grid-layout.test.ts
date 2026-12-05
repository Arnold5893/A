import { describe,expect,it } from 'vitest';
import type { TaskDTO } from '../../packages/contracts/index.js';
import { timestamp } from '../../packages/date/index.js';
import { daySegments,layoutTimeDay } from '../../apps/desktop/src/renderer/features/views/time-grid-layout';
const date='2026-12-04',zone='Asia/Shanghai';
function task(id:string,start:string,end:string):TaskDTO{return {id,title:id,recordDate:date,scheduledStart:timestamp(date,start,zone),scheduledEnd:timestamp(date,end,zone),estimatedMinutes:null,estimatedRaw:null,completed:false,progressPercent:null,actualSeconds:0,hasRecordedTime:false,unparsedTimeEntryCount:0,timeEntryCount:0,reflection:null,tags:[],habitId:null,linkedDocumentLabel:null,customValues:{},version:1};}
const layout=(tasks:TaskDTO[],width=140,hour=108,mode:'day'|'week'='week')=>layoutTimeDay(daySegments(tasks,date,zone),width,hour,mode);
describe('真实时间与文字范围分别布局',()=>{
  it('1分钟和3分钟相邻但不重叠：标记准确、标签不遮挡、共享一条时间泳道',()=>{
    const result=layout([task('a','20:06','20:07'),task('b','20:09','20:12')]);
    expect(result.markers.map(item=>[item.start,item.end,item.lane,item.lanes])).toEqual([[1206,1207,0,1],[1209,1212,0,1]]);
    expect(result.markers[0].height).toBeCloseTo(1.8);expect(result.markers[1].top-result.markers[0].top).toBeCloseTo(5.4);
    expect(result.labels[0].textBounds.height).toBe(20);expect(result.labels[0].hitBounds.height).toBe(26);
    const [a,b]=result.labels;expect(b.top).toBeGreaterThanOrEqual(a.top+a.height+4);expect(result.labels.every(item=>item.kind==='compact')).toBe(true);
  });
  it('日视图优先横向避让，避免改变短事项标签的纵坐标',()=>{
    const {labels}=layout([task('a','20:06','20:07'),task('b','20:09','20:12')],800,108,'day');
    expect(labels[1].top-labels[0].top).toBeCloseTo(5.4);expect(labels[1].left).toBeGreaterThan(labels[0].left+labels[0].width);
  });
  it('真实重叠横向分栏，首尾相接不视作并行；输入顺序不影响布局',()=>{
    const items=[task('a','20:00','20:30'),task('b','20:10','20:40'),task('c','20:40','21:00')];
    const a=layout(items,600,108,'day'),b=layout([...items].reverse(),600,108,'day');expect(a).toEqual(b);
    expect(a.markers.map(i=>i.lanes)).toEqual([2,2,1]);expect(a.markers[0].left).not.toBe(a.markers[1].left);expect(a.markers[0].height).toBe(54);
  });
  it('显示状态取决于像素空间，缩放后可从紧凑标签变为单行或双行',()=>{
    const item=task('a','20:00','20:10');expect(layout([item],400,108,'day').labels[0].kind).toBe('compact');expect(layout([item],400,180,'day').labels[0].kind).toBe('line');expect(layout([item],400,300,'day').labels[0].kind).toBe('full');
  });
  it('仅聚合局部密集短事项，准确时间标记及其他时段事项保留',()=>{
    const items=Array.from({length:12},(_,i)=>task(`short-${i}`,`20:${String(i).padStart(2,'0')}`,`20:${String(i+1).padStart(2,'0')}`));items.push(task('later','22:00','22:30'));
    const result=layout(items);expect(result.markers).toHaveLength(13);expect(result.labels.some(label=>label.kind==='group'&&label.items.length>1)).toBe(true);expect(result.labels.find(label=>label.items.some(i=>i.task.id==='later'))?.items).toHaveLength(1);
    expect(new Set(result.labels.flatMap(label=>label.items.map(i=>i.task.id))).size).toBe(13);
    for(let i=0;i<result.labels.length;i++)for(let j=i+1;j<result.labels.length;j++){const a=result.labels[i],b=result.labels[j];expect(a.left+a.width<=b.left||b.left+b.width<=a.left||a.top+a.height<=b.top||b.top+b.height<=a.top).toBe(true);}
  });
  it('跨日只剪裁显示区间，原始端点不改变',()=>{
    const original={...task('overnight','23:58','23:59'),scheduledEnd:timestamp('2026-12-05','00:03',zone)};
    expect(daySegments([original],date,zone)[0]).toMatchObject({start:1438,end:1440});expect(daySegments([original],'2026-12-05',zone)[0]).toMatchObject({start:0,end:3});expect(original.scheduledEnd).toBe(timestamp('2026-12-05','00:03',zone));
  });
  it('一天末尾短标签保持在当天列内',()=>{const result=layout([task('last','23:58','23:59')]);expect(result.labels[0].top+result.labels[0].height).toBeLessThanOrEqual(24*108);expect(result.markers[0].top).toBeCloseTo(1438*1.8);});
  it('后面的密集时段不会吞掉前面已避让的两个稀疏短事项',()=>{
    const items=[task('a','20:06','20:07'),task('b','20:09','20:12'),...Array.from({length:12},(_,i)=>task(`dense-${i}`,`20:${25+i}`,`20:${26+i}`))];
    const result=layout(items,150);expect(result.labels.find(label=>label.key==='a')?.kind).toBe('compact');expect(result.labels.find(label=>label.key==='b')?.kind).toBe('compact');expect(result.labels.filter(label=>label.kind==='group').flatMap(label=>label.items.map(i=>i.task.id))).not.toContain('a');
  });
  it('只设置开始时间的事项表达为时间点，不凭空补上持续时长',()=>{
    const original={...task('point','20:06','20:07'),scheduledEnd:null};
    const result=layout([original]);expect(result.markers[0]).toMatchObject({start:1206,end:1206,height:0});expect(result.labels[0].kind).toBe('compact');expect(original.scheduledEnd).toBeNull();
  });
});
