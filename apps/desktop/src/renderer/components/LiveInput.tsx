import { useEffect, useRef, useState, type ComponentPropsWithoutRef } from 'react';
export function LiveInput({value,onSave,onError,preserveNonempty=false,...props}:Omit<ComponentPropsWithoutRef<'input'>,'value'|'onChange'|'onError'> & {value:string|number|null;preserveNonempty?:boolean;onSave:(value:string)=>Promise<unknown>;onError:(error:Error)=>void}){
 const [text,setText]=useState(String(value??''));
 const latest=useRef(text),submitted=useRef(text),focused=useRef(false),composing=useRef(false),timer=useRef<ReturnType<typeof setTimeout>|null>(null);
 const handlers=useRef({onSave,onError});handlers.current={onSave,onError};
 const flush=()=>{if(timer.current)clearTimeout(timer.current);if(composing.current||latest.current===submitted.current)return;const next=latest.current;submitted.current=next;void handlers.current.onSave(next).catch(error=>{submitted.current='\u0000';handlers.current.onError(error);});};
 const schedule=()=>{if(timer.current)clearTimeout(timer.current);timer.current=setTimeout(flush,180);};
 useEffect(()=>{if(!focused.current){const next=String(value??'');setText(next);latest.current=next;submitted.current=next;}},[value]);
 useEffect(()=>()=>flush(),[]);
 return <input {...props} value={text} onChange={e=>{latest.current=e.target.value;setText(e.target.value);if(!composing.current)schedule();}} onFocus={e=>{focused.current=true;props.onFocus?.(e);}} onBlur={e=>{focused.current=false;if(preserveNonempty&&!latest.current.trim()){if(timer.current)clearTimeout(timer.current);const fallback=String(value??'');latest.current=fallback;submitted.current=fallback;setText(fallback);onError(new Error('已恢复原标题；如需移除，请使用删除事项'));}else flush();props.onBlur?.(e);}} onCompositionStart={()=>{composing.current=true;if(timer.current)clearTimeout(timer.current);}} onCompositionEnd={e=>{composing.current=false;latest.current=e.currentTarget.value;schedule();}}/>;
}
