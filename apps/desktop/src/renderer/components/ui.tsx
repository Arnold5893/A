import {userFacingError} from '../../../../../packages/contracts/user-error.js';
import { forwardRef, useId, useState, type ReactNode, type ComponentPropsWithoutRef } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import * as Popover from '@radix-ui/react-popover';
import { X, CalendarDays } from 'lucide-react';
import { CalendarPanel } from './CalendarPanel';
import './temporal-picker.css';
import './form-surfaces.css';
import { dateOnly, today } from '../../../../../packages/date/index.js';
export const IconButton=forwardRef<HTMLButtonElement,ComponentPropsWithoutRef<'button'>&{label:string;active?:boolean}>(function IconButton({label,children,active=false,className='',...props},ref){return<button data-no-tooltip={label.startsWith('关闭')?'':undefined} {...props} ref={ref} type="button" className={`icon-button ${active?'active':''} ${className}`} aria-label={label} data-tooltip={label}>{children}</button>;});
export function Modal({open,onOpenChange,title,children,wide=false,size='default',className='',hideClose=false}:{open:boolean;onOpenChange:(v:boolean)=>void;title:string;children:ReactNode;wide?:boolean;size?:'default'|'compact';className?:string;hideClose?:boolean}){return<Dialog.Root open={open} onOpenChange={onOpenChange}><Dialog.Portal><Dialog.Overlay className="modal-overlay"/><Dialog.Content className={`modal ${wide?'wide':''} ${size==='compact'?'modal-compact':''} ${className}`.trim()} aria-describedby={undefined}><div className="modal-head"><Dialog.Title>{title}</Dialog.Title>{!hideClose&&<Dialog.Close asChild><IconButton label="关闭"><X size={18}/></IconButton></Dialog.Close>}</div>{children}</Dialog.Content></Dialog.Portal></Dialog.Root>;}

export function Menu({trigger,children,align='end',className=''}:{trigger:ReactNode;children:ReactNode;align?:'start'|'end';className?:string}){return<Popover.Root><Popover.Trigger asChild>{trigger}</Popover.Trigger><Popover.Portal><Popover.Content className={`popover menu ${className}`.trim()} sideOffset={6} align={align}>{children}<Popover.Arrow className="popover-arrow"/></Popover.Content></Popover.Portal></Popover.Root>;}
export function DatePicker({value,onChange,zone,placeholder='添加日期',disabled=false,clearable=true,label,allowTextInput=true}:{value:string|null;onChange:(v:string|null)=>void;zone:string;placeholder?:string;disabled?:boolean;clearable?:boolean;label?:string;allowTextInput?:boolean}){
 const feedbackId=useId();const [open,setOpen]=useState(false);const [input,setInput]=useState(value??'');const [error,setError]=useState('');
 const choose=(d:string|null)=>{onChange(d);setInput(d??'');setOpen(false);setError('');};
 return<Popover.Root open={open} onOpenChange={v=>{setOpen(v);if(v){setInput(value??'');setError('');}}}><Popover.Trigger asChild><button type="button" disabled={disabled} aria-label={label} className={`date-trigger ${!value?'muted':''}`}><CalendarDays size={15}/>{value??placeholder}</button></Popover.Trigger><Popover.Portal><Popover.Content className={`popover date-picker ${allowTextInput?'':'calendar-only'}`} sideOffset={6} align="start">{allowTextInput&&<><input aria-label="输入日期" aria-invalid={!!error} aria-describedby={error?feedbackId:undefined} value={input} placeholder="YYYY-MM-DD" onChange={e=>setInput(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing)try{choose(dateOnly(input));}catch(err){setError((err as Error).message);}}}/><FieldFeedback id={feedbackId} message={error}/></>}<CalendarPanel value={value} zone={zone} onChange={choose}/><div className="date-footer"><button onClick={()=>choose(today(zone))}>今天</button>{clearable&&<button onClick={()=>choose(null)}>清除</button>}</div></Popover.Content></Popover.Portal></Popover.Root>;
}
export function Empty({children}:{children:ReactNode}){return<div className="empty-state">{children}</div>;}
export function LoadState({error,retry}:{error?:Error|null;retry?:()=>void}){return error?<div className="load-state error">{userFacingError(error)}<button className="button" onClick={retry}>重试</button></div>:<div className="skeleton"><i/><i/><i/></div>;}
export function Field({label,children}:{label:string;children:ReactNode}){return<label className="form-field"><span>{label}</span>{children}</label>;}

export function FieldFeedback({message,id,className=''}:{message?:string;id?:string;className?:string}){return <div id={id} className={`field-feedback ${className}`.trim()} role={message?'alert':undefined} data-empty={!message||undefined}>{message||'\u00a0'}</div>;}
