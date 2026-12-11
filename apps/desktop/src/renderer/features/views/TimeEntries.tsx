import {useEffect,useState} from 'react';
import {formatInTimeZone} from 'date-fns-tz';
import {Plus,Trash2} from 'lucide-react';
import type {TaskDTO,TimeEntryDTO} from '../../../../../../packages/contracts/index.js';
import {timestamp} from '../../../../../../packages/date/index.js';
import {userFacingError} from '../../../../../../packages/contracts/user-error.js';
import {Field,Modal} from '../../components/ui';
import {TemporalInput} from '../../components/TemporalInput';

type TimePatch={durationSeconds?:number|null;rawText?:string|null;note:string;startedAt?:string|null;endedAt?:string|null};
type Draft={mode:'duration'|'interval';minutes:string;start:string;end:string;note:string};
export function TimeEntries({task,zone,readonly,save,remove,onDirty,onBusy}:{task:TaskDTO;zone:string;readonly:boolean;save:(entryId:string|null,patch:TimePatch)=>Promise<void>;remove:(entryId:string)=>Promise<void>;onDirty:(key:string,dirty:boolean)=>void;onBusy:(key:string,busy:boolean)=>void}){
 const [adding,setAdding]=useState(false);
 return <section className="time-entries time-entries-editor" aria-label="实际用时明细"><div className="time-section-head"><h3>用时明细</h3><span className="spacer"/>{!readonly&&<button type="button" className="button" disabled={adding} onClick={()=>setAdding(true)}><Plus size={15}/>添加一段</button>}</div><p className="detail-help">实际时长由已保存的分段自动汇总。空白草稿不计入合计。</p>{!task.entries?.length&&!adding&&<p className="detail-help">尚未记录实际用时。</p>}
 {task.entries?.map((entry,index)=><TimeEntryEditor key={entry.id} entry={entry} index={index} zone={zone} readonly={readonly} save={patch=>save(entry.id,patch)} remove={()=>remove(entry.id)} onDirty={onDirty} onBusy={onBusy}/>)}
 {adding&&<TimeEntryEditor key="new" entry={null} index={task.entries?.length??0} zone={zone} readonly={false} save={async patch=>{await save(null,patch);setAdding(false);}} cancel={()=>setAdding(false)} onDirty={onDirty} onBusy={onBusy}/>}
 </section>;
}
function TimeEntryEditor({entry,index,zone,readonly,save,remove,cancel,onDirty,onBusy}:{entry:TimeEntryDTO|null;index:number;zone:string;readonly:boolean;save:(patch:TimePatch)=>Promise<void>;remove?:()=>Promise<void>;cancel?:()=>void;onDirty:(key:string,dirty:boolean)=>void;onBusy:(key:string,busy:boolean)=>void}){
 const key=entry?.id??'new-time';
 const initial=():Draft=>({mode:entry?.startedAt||entry?.endedAt?'interval':'duration',minutes:entry?.rawText??(entry?.durationSeconds==null?'':String(entry.durationSeconds/60)),start:entry?.startedAt?formatInTimeZone(entry.startedAt,zone,"yyyy-MM-dd'T'HH:mm"):'',end:entry?.endedAt?formatInTimeZone(entry.endedAt,zone,"yyyy-MM-dd'T'HH:mm"):'',note:entry?.note??''});
 const [draft,setDraft]=useState(initial),[dirty,setDirty]=useState(false),[pending,setPending]=useState(false),[error,setError]=useState(''),[confirmDelete,setConfirmDelete]=useState(false),[invalid,setInvalid]=useState({start:false,end:false}),[editing,setEditing]=useState(!entry);
 useEffect(()=>{if(!dirty)setDraft(initial());},[entry,zone,dirty]);
 useEffect(()=>{onDirty(key,dirty||!entry);return()=>onDirty(key,false);},[key,dirty,entry,onDirty]);
 const change=(patch:Partial<Draft>)=>{setDraft(value=>({...value,...patch}));setDirty(true);setError('');};
 const minutes=Number(draft.minutes);const numeric=draft.minutes.trim()!==''&&Number.isFinite(minutes);
 let seconds:number|null=null;let problem='';
 if(draft.mode==='duration'){if(!draft.minutes.trim())problem='请填写用时';else if(numeric&&minutes<0)problem='用时不能为负数';else if(numeric)seconds=minutes*60;}
 else if(!draft.start||!draft.end)problem='请同时填写实际开始和结束时间';
 else if(invalid.start||invalid.end)problem='请修正日期时间格式';
 else{try{seconds=(Date.parse(timestamp(draft.end.slice(0,10),draft.end.slice(11,16),zone))-Date.parse(timestamp(draft.start.slice(0,10),draft.start.slice(11,16),zone)))/1000;if(seconds<0)problem='实际结束不能早于实际开始，请检查日期';}catch{problem='请填写有效的日期时间';}}
 const apply=async()=>{if(problem)return;setPending(true);onBusy(key,true);setError('');try{const patch:TimePatch=draft.mode==='duration'?{durationSeconds:numeric?seconds:null,rawText:numeric?null:draft.minutes.trim(),note:draft.note}:{startedAt:timestamp(draft.start.slice(0,10),draft.start.slice(11,16),zone),endedAt:timestamp(draft.end.slice(0,10),draft.end.slice(11,16),zone),note:draft.note};await save(patch);setDirty(false);setEditing(false);}catch(e){setError(userFacingError(e));}finally{setPending(false);onBusy(key,false);}};
 const displayedSeconds=entry?.durationSeconds;
 return <div className="time-entry-card" role="group" aria-label={`用时分段 ${index+1}`}><div className="time-entry-heading"><strong>第 {index+1} 段</strong><span>{entry?(entry.rawText??(displayedSeconds==null?'未填写':`${Number((displayedSeconds/60).toFixed(2))} 分钟`)):'未保存'}</span>{!readonly&&!editing&&<button type="button" className="button" aria-label="编辑用时分段" onClick={()=>setEditing(true)}>编辑</button>}</div>
 {readonly||!editing?<><p className="detail-help">{entry?.startedAt&&entry?.endedAt?`${formatInTimeZone(entry.startedAt,zone,'yyyy-MM-dd HH:mm')} — ${formatInTimeZone(entry.endedAt,zone,'yyyy-MM-dd HH:mm')}`:'直接填写时长'}</p>{entry?.note&&<p>{entry.note}</p>}</>:<>
 <div className="time-entry-mode" aria-label="录入方式">{([['duration','直接填写时长'],['interval','按起止时间计算']] as const).map(([mode,label])=><button type="button" key={mode} aria-pressed={draft.mode===mode} className={draft.mode===mode?'selected':''} disabled={pending} onClick={()=>{if(draft.mode!==mode)change({mode});}}>{label}</button>)}</div>
 {draft.mode==='duration'?<Field label="用时（分钟）"><input aria-label="分段分钟" value={draft.minutes} placeholder="填写分钟数" disabled={pending} onChange={e=>change({minutes:e.target.value})}/></Field>:<div className="time-entry-endpoints"><Field label="实际开始"><TemporalInput mode="datetime-local" label="分段开始" value={draft.start} zone={zone} disabled={pending} onValidityChange={valid=>setInvalid(value=>({...value,start:!valid}))} onChange={start=>change({start})}/></Field><Field label="实际结束"><TemporalInput mode="datetime-local" label="分段结束" value={draft.end} zone={zone} disabled={pending} onValidityChange={valid=>setInvalid(value=>({...value,end:!valid}))} onChange={end=>change({end})}/></Field><p className="time-calculated" role="status">计算用时：{problem?'待填写有效起止时间':`${Number(((seconds??0)/60).toFixed(2))} 分钟`}</p></div>}
 <Field label="说明"><input aria-label="分段说明" value={draft.note} placeholder="可选" disabled={pending} onChange={e=>change({note:e.target.value})}/></Field>
 {draft.mode==='duration'&&draft.minutes.trim()&&!numeric&&<p className="detail-help">文字将保留在分段中，不计入数字合计。</p>}
 {entry&&(entry.startedAt||entry.endedAt)&&draft.mode==='duration'&&<p className="detail-help">保存后将改为直接填写时长，并清除原起止时间；取消不会改变原记录。</p>}
 {((dirty&&problem)||error)&&<p className="error" role="alert">{error||problem}</p>}
 <footer className="time-entry-actions">{entry&&<button type="button" className="button danger" aria-label="删除用时分段" disabled={pending} onClick={()=>setConfirmDelete(true)}><Trash2 size={14}/>删除</button>}<span className="spacer"/>{editing&&<><button type="button" className="button" disabled={pending} onClick={()=>{if(cancel)cancel();else{setDraft(initial());setDirty(false);setEditing(false);setInvalid({start:false,end:false});setError('');}}}>取消</button><button type="button" className="button primary" disabled={pending||!!problem||!!entry&&!dirty} onClick={()=>void apply()}>{pending?'保存中…':'保存分段'}</button></>}</footer>
 <Modal open={confirmDelete} onOpenChange={value=>{if(!pending)setConfirmDelete(value);}} title="删除这段用时？" size="compact"><p className="detail-help">删除后将重新计算实际总时长；时长型习惯的完成状态也会相应更新。</p><footer className="modal-footer"><button className="button" disabled={pending} onClick={()=>setConfirmDelete(false)}>取消</button><button className="button danger" disabled={pending} onClick={()=>{setPending(true);onBusy(key,true);void remove?.().catch(e=>{setError(userFacingError(e));setConfirmDelete(false);}).finally(()=>{setPending(false);onBusy(key,false);});}}>删除用时</button></footer></Modal>
 </>}
 </div>;
}
