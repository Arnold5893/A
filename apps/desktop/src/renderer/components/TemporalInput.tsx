import {useEffect,useId,useRef,useState} from 'react';
import * as Popover from '@radix-ui/react-popover';
import {Clock,CalendarClock} from 'lucide-react';
import {formatInTimeZone} from 'date-fns-tz';
import {CalendarPanel} from './CalendarPanel';
import {FieldFeedback} from './ui';
import {normalizeTemporalValue,type TemporalMode} from './temporal-value';
import './temporal-picker.css';
function TimeColumn({label,count,value,onChange}:{label:string;count:number;value:number;onChange:(value:number)=>void}){
 const ref=useRef<HTMLDivElement>(null);
 useEffect(()=>{const item=ref.current?.querySelector<HTMLElement>('[aria-selected="true"]');if(item&&ref.current)ref.current.scrollTop=item.offsetTop-ref.current.clientHeight/2+item.offsetHeight/2;},[]);
 return <div className="time-column"><span>{label}</span><div ref={ref} className="time-options" role="listbox" aria-label={label} tabIndex={0} onKeyDown={event=>{const next=event.key==='ArrowDown'?Math.min(count-1,value+1):event.key==='ArrowUp'?Math.max(0,value-1):event.key==='Home'?0:event.key==='End'?count-1:null;if(next!==null){event.preventDefault();event.stopPropagation();onChange(next);ref.current?.querySelectorAll('button')[next]?.scrollIntoView({block:'nearest'});}}}>{Array.from({length:count},(_,index)=><button type="button" role="option" aria-selected={value===index} className={value===index?'selected':''} tabIndex={-1} key={index} onClick={()=>onChange(index)}>{String(index).padStart(2,'0')}</button>)}</div></div>;
}
export function TemporalInput({value,onChange,label,mode='time',disabled=false,zone=Intl.DateTimeFormat().resolvedOptions().timeZone,onValidityChange}:{value:string;onChange:(value:string)=>void;label:string;mode?:TemporalMode;disabled?:boolean;zone?:string;onValidityChange?:(valid:boolean)=>void}){
 const display=(value:string)=>value.replace('T',' '),[text,setText]=useState(display(value)),[open,setOpen]=useState(false),[draft,setDraft]=useState(''),[error,setError]=useState('');const focused=useRef(false),composing=useRef(false),id=useId();
 useEffect(()=>{if(!focused.current)setText(display(value));},[value]);
 const commit=(raw:string)=>{if(composing.current)return false;try{const next=normalizeTemporalValue(raw,mode);setText(display(next));setError('');onValidityChange?.(true);if(next!==value)onChange(next);return true;}catch(e){setError((e as Error).message);onValidityChange?.(false);return false;}};
 const changeOpen=(next:boolean)=>{if(next){let initial=value;try{initial=normalizeTemporalValue(text,mode)||value;}catch{/* Use the last saved value until a valid selection is made. */}setDraft(initial||formatInTimeZone(new Date(),zone,mode==='time'?'HH:mm':"yyyy-MM-dd'T'HH:mm"));setError('');}setOpen(next);};
 const time=mode==='time'?draft:draft.slice(11),hour=Number(time.slice(0,2)||0),minute=Number(time.slice(3,5)||0);
 const chooseTime=(h:number,m:number)=>{const time=`${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}`;setDraft(mode==='time'?time:`${draft.slice(0,10)}T${time}`);};
 return <div className="temporal-control"><Popover.Root open={open} onOpenChange={changeOpen}><div className="temporal-field" data-invalid={!!error}>
 <input type="text" step={60} inputMode={mode==='time'?'numeric':'text'} aria-label={label} aria-invalid={!!error} aria-describedby={error?id:undefined} placeholder={mode==='time'?'HH:mm':'YYYY-MM-DD HH:mm'} value={text} disabled={disabled} onFocus={()=>{focused.current=true;}} onChange={event=>setText(event.target.value)} onCompositionStart={()=>{composing.current=true;}} onCompositionEnd={event=>{composing.current=false;if(!focused.current)commit(event.currentTarget.value);}} onBlur={event=>{focused.current=false;commit(event.currentTarget.value);}} onKeyDown={event=>{if(event.nativeEvent.isComposing||event.nativeEvent.keyCode===229)return;if(event.key==='Enter'){event.preventDefault();event.stopPropagation();commit(event.currentTarget.value);}else if(event.key==='ArrowDown'&&event.altKey){event.preventDefault();changeOpen(true);}}}/>
 <Popover.Trigger asChild><button type="button" disabled={disabled} aria-label={`选择${label}`} data-no-tooltip="" className="temporal-trigger">{mode==='time'?<Clock size={16}/>:<CalendarClock size={16}/>}</button></Popover.Trigger></div>
 <Popover.Portal><Popover.Content aria-label={`${label}选择器`} className={`popover temporal-picker ${mode==='datetime-local'?'with-date':''}`} sideOffset={7} align="start" collisionPadding={10} onKeyDown={event=>{if(event.key==='Enter'&&!event.nativeEvent.isComposing){event.preventDefault();if(commit(draft))setOpen(false);}}}>
 <div className="temporal-picker-body">{mode==='datetime-local'&&<div className="temporal-calendar"><CalendarPanel zone={zone} value={draft.slice(0,10)} onChange={date=>setDraft(`${date}T${time}`)}/></div>}<div className="time-columns"><TimeColumn label="小时" count={24} value={hour} onChange={h=>chooseTime(h,minute)}/><TimeColumn label="分钟" count={60} value={minute} onChange={m=>chooseTime(hour,m)}/></div></div>
 <div className="temporal-footer"><button type="button" onClick={()=>{commit('');setOpen(false);}}>清除</button><span/><button type="button" onClick={()=>setOpen(false)}>取消</button><button type="button" className="temporal-apply" onClick={()=>{if(commit(draft))setOpen(false);}}>确定</button></div>
 </Popover.Content></Popover.Portal></Popover.Root><FieldFeedback id={id} className="temporal-error" message={error}/></div>;
}
