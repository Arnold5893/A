import {useEffect,useRef,useState} from 'react';
import {Search,X} from 'lucide-react';
import {IconButton} from './ui';
export function ToolbarSearch({value,onChange,label,inputLabel,closeLabel,placeholder}:{value:string;onChange:(value:string)=>void;label:string;inputLabel:string;closeLabel:string;placeholder:string}){
 const [open,setOpen]=useState(false),input=useRef<HTMLInputElement>(null),button=useRef<HTMLButtonElement>(null);const expanded=open||!!value;
 useEffect(()=>{if(open)input.current?.focus({preventScroll:true});},[open]);
 const close=()=>{onChange('');setOpen(false);button.current?.focus({preventScroll:true});};
 return <div className={`toolbar-search-slot ${expanded?'open':''}`}><div className="toolbar-search">
  <IconButton ref={button} label={label} aria-expanded={expanded} onClick={()=>{setOpen(true);input.current?.focus({preventScroll:true});}}><Search size={17}/></IconButton>
  <input ref={input} aria-label={inputLabel} placeholder={placeholder} tabIndex={expanded?0:-1} aria-hidden={!expanded} value={value} onChange={event=>onChange(event.target.value)} onKeyDown={event=>{if(event.key==='Escape'&&!event.nativeEvent.isComposing){event.preventDefault();event.stopPropagation();close();}}}/>
  <IconButton label={closeLabel} tabIndex={expanded?0:-1} onClick={close}><X size={14}/></IconButton>
 </div></div>;
}
