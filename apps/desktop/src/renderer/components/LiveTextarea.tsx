import { useEffect, useRef, useState, type ComponentPropsWithoutRef } from 'react';
export function LiveTextarea({value,onSave,onError,...props}:Omit<ComponentPropsWithoutRef<'textarea'>,'value'|'onChange'|'onError'> & {value:string|null;onSave:(text:string)=>Promise<unknown>;onError:(error:Error)=>void}){
 const [text,setText]=useState(value??'');const active=useRef(false),composing=useRef(false),latest=useRef(text),sent=useRef(text);
 const timer=useRef<ReturnType<typeof setTimeout>|null>(null),handlers=useRef({onSave,onError});handlers.current={onSave,onError};
 const flush=()=>{if(timer.current)clearTimeout(timer.current);if(composing.current||sent.current===latest.current)return;sent.current=latest.current;void handlers.current.onSave(latest.current).catch(e=>{sent.current='\u0000';handlers.current.onError(e);});};
 useEffect(()=>{if(!active.current){setText(value??'');latest.current=value??'';sent.current=value??'';}},[value]);
 useEffect(()=>()=>flush(),[]);
 return<textarea {...props} value={text} onChange={e=>{latest.current=e.target.value;setText(e.target.value);if(timer.current)clearTimeout(timer.current);if(!composing.current)timer.current=setTimeout(flush,180);}} onFocus={()=>{active.current=true;}} onBlur={()=>{active.current=false;flush();}} onCompositionStart={()=>{composing.current=true;if(timer.current)clearTimeout(timer.current);}} onCompositionEnd={e=>{composing.current=false;latest.current=e.currentTarget.value;timer.current=setTimeout(flush,180);}}/>;
}
