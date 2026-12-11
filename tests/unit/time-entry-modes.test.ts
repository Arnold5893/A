import {it,expect} from 'vitest';import {mkdtemp,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {LocalWorkspace} from '../../apps/desktop/src/main/local/workspace.js';import type {TaskDTO} from '../../packages/contracts/index.js';
it('区间用时不能被表格总时长静默覆盖，明确切换方式才清除起止时间',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'a-time-modes-'));const w=new LocalWorkspace(dir);
 try{await w.open();const task=(await w.request('createTask',{title:'用时模式',directRecords:true}) as {data:TaskDTO}).data;
 let value=(await w.request('addTime',{id:task.id,startedAt:'2026-12-10T01:00:00.000Z',endedAt:'2026-12-10T02:00:00.000Z',note:'实际区间'}) as {data:TaskDTO}).data;expect(value.actualSeconds).toBe(3600);const entry=value.entries![0];
 await expect(w.request('manualDuration',{id:task.id,value:'15'})).rejects.toThrow('起止时间');
 await expect(w.request('updateTime',{id:task.id,entryId:entry.id,endedAt:'2026-12-10T00:00:00.000Z'})).rejects.toThrow('不能早于');
 value=(await w.request('task',{id:task.id}) as {data:TaskDTO}).data;expect(value.actualSeconds).toBe(3600);expect(value.entries![0].startedAt).toBe(entry.startedAt);
 value=(await w.request('updateTime',{id:task.id,entryId:entry.id,durationSeconds:900,rawText:null,note:'明确改为直接填写'}) as {data:TaskDTO}).data;expect(value.actualSeconds).toBe(900);expect(value.entries![0].startedAt).toBeNull();expect(value.entries![0].endedAt).toBeNull();
 value=(await w.request('addTime',{id:task.id,rawText:'待定',durationSeconds:null,note:''}) as {data:TaskDTO}).data;expect(value.actualSeconds).toBe(900);expect(value.unparsedTimeEntryCount).toBe(1);
 }finally{await w.close();await rm(dir,{recursive:true,force:true});}
},30000);
