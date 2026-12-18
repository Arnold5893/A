import {it,expect} from 'vitest';import {mkdtemp,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {LocalWorkspace} from '../../apps/desktop/src/main/local/workspace.js';import type {TaskDTO} from '../../packages/contracts/index.js';
it('区间用时与直接填写的时长互相替换，纯文字时长一律折算成秒',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'a-time-modes-'));const w=new LocalWorkspace(dir);
 try{await w.open();const task=(await w.request('createTask',{title:'用时模式',directRecords:true}) as {data:TaskDTO}).data;
 const read=async()=>(await w.request('task',{id:task.id}) as {data:TaskDTO}).data;
 let value=(await w.request('addTime',{id:task.id,startedAt:'2026-12-10T01:00:00.000Z',endedAt:'2026-12-10T02:00:00.000Z',note:'实际区间'}) as {data:TaskDTO}).data;
 expect(value.actualSeconds).toBe(3600);expect(value.entries).toHaveLength(1);
 // 表格里改总时长等于明确切换口径：整体替换，不留旧区间也不叠加。
 value=(await w.request('manualDuration',{id:task.id,value:'15'}) as {data:TaskDTO}).data;
 expect(value.actualSeconds).toBe(900);expect(value.entries).toHaveLength(1);expect(value.entries![0].startedAt).toBeNull();
 // 再写成区间同样整体替换，不会变成两段。
 value=(await w.request('manualTime',{id:task.id,startedAt:'2026-12-10T01:00:00.000Z',endedAt:'2026-12-10T02:00:00.000Z'}) as {data:TaskDTO}).data;
 expect(value.actualSeconds).toBe(3600);expect(value.entries).toHaveLength(1);const entry=value.entries![0];
 await expect(w.request('updateTime',{id:task.id,entryId:entry.id,endedAt:'2026-12-10T00:00:00.000Z'})).rejects.toThrow('不能早于');
 value=await read();expect(value.actualSeconds).toBe(3600);expect(value.entries![0].startedAt).toBe(entry.startedAt);
 value=(await w.request('updateTime',{id:task.id,entryId:entry.id,durationSeconds:900,rawText:null,note:'明确改为直接填写'}) as {data:TaskDTO}).data;
 expect(value.actualSeconds).toBe(900);expect(value.entries![0].startedAt).toBeNull();expect(value.entries![0].endedAt).toBeNull();
 // 只给开始或只给结束都不算有效区间。
 await expect(w.request('manualTime',{id:task.id,startedAt:'2026-12-10T01:00:00.000Z'})).rejects.toThrow('同时填写');
 // 纯文字时长不再入库：无法识别就报错，能识别就直接折算，避免出现「0 分钟 · 有未解析用时」。
 await expect(w.request('addTime',{id:task.id,rawText:'待定',durationSeconds:null,note:''})).rejects.toThrow('无法识别');
 value=(await w.request('addTime',{id:task.id,rawText:'1 小时 30 分',durationSeconds:null,note:''}) as {data:TaskDTO}).data;
 expect(value.actualSeconds).toBe(6300);expect(value.unparsedTimeEntryCount).toBe(0);
 }finally{await w.close();await rm(dir,{recursive:true,force:true});}
},30000);
