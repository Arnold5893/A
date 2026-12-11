import {useState} from 'react';
import {formatInTimeZone} from 'date-fns-tz';
import type {TaskDTO} from '../../../../../../packages/contracts/index.js';
import {timestamp} from '../../../../../../packages/date/index.js';
import {userFacingError} from '../../../../../../packages/contracts/user-error.js';
import {Field,Modal} from '../../components/ui';
import {TemporalInput} from '../../components/TemporalInput';

export function TaskSchedule({task,zone,readonly,save}:{task:TaskDTO;zone:string;readonly:boolean;save:(patch:Record<string,unknown>)=>Promise<unknown>}){
 const [open,setOpen]=useState(false),[start,setStart]=useState(''),[end,setEnd]=useState(''),[pending,setPending]=useState(false),[error,setError]=useState(''),[invalid,setInvalid]=useState({start:false,end:false});
 const format=(value:string|null)=>value?formatInTimeZone(value,zone,"yyyy-MM-dd'T'HH:mm"):'';
 const initialStart=format(task.scheduledStart),initialEnd=format(task.scheduledEnd);const dirty=start!==initialStart||end!==initialEnd;
 const problem=invalid.start||invalid.end?'请修正日期时间格式':end&&!start?'请先填写计划开始时间':end&&start&&end<=start?'计划结束必须晚于计划开始，请明确选择正确的结束日期':'';
 const changeOpen=(value:boolean)=>{if(pending)return;if(value){setStart(initialStart);setEnd(initialEnd);setInvalid({start:false,end:false});setError('');setOpen(true);}else if(!dirty||window.confirm('放弃尚未保存的计划安排？'))setOpen(false);};
 const apply=async()=>{if(problem)return;setPending(true);setError('');try{await save({scheduledStart:start?timestamp(start.slice(0,10),start.slice(11,16),zone):null,scheduledEnd:end?timestamp(end.slice(0,10),end.slice(11,16),zone):null});setOpen(false);}catch(e){setError(userFacingError(e));}finally{setPending(false);}};
 const summary=task.scheduledStart?`${formatInTimeZone(task.scheduledStart,zone,'MM-dd HH:mm')}${task.scheduledEnd?' — '+formatInTimeZone(task.scheduledEnd,zone,'MM-dd HH:mm'):''}`:'添加计划时间';
 return <Field label="计划安排"><button type="button" className="schedule-summary" aria-label="编辑计划安排" disabled={readonly} onClick={()=>changeOpen(true)}>{summary}</button><Modal open={open} onOpenChange={changeOpen} title="计划安排" size="compact"><p className="detail-help">用于日历中的计划时间，不计入实际用时。跨午夜请明确选择次日。</p><div className="schedule-editor"><Field label="计划开始"><TemporalInput label="计划开始" mode="datetime-local" value={start} zone={zone} disabled={pending} onValidityChange={valid=>setInvalid(value=>({...value,start:!valid}))} onChange={setStart}/></Field><Field label="计划结束"><TemporalInput label="计划结束" mode="datetime-local" value={end} zone={zone} disabled={pending} onValidityChange={valid=>setInvalid(value=>({...value,end:!valid}))} onChange={setEnd}/></Field></div>{start&&task.recordDate!==start.slice(0,10)&&<p className="detail-help">保存后，记录日期将同步为 {start.slice(0,10)}。</p>}{(problem||error)&&<p className="error" role="alert">{problem||error}</p>}<footer className="modal-footer"><button type="button" className="button" disabled={pending} onClick={()=>setOpen(false)}>取消</button><button type="button" className="button primary" disabled={pending||!dirty||!!problem} onClick={()=>void apply()}>{pending?'保存中…':'保存计划安排'}</button></footer></Modal></Field>;
}
