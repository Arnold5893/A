import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';

export function HoverSubmenu({label,icon,positioning='fixed',itemRole,children}:{label:string;icon?:ReactNode;positioning?:'fixed'|'absolute';itemRole?:'menuitem';children:ReactNode}){
 const id=useId();const [open,setOpen]=useState(false);const [position,setPosition]=useState({left:0,top:0});
 const trigger=useRef<HTMLButtonElement>(null),panel=useRef<HTMLDivElement>(null);const timer=useRef<ReturnType<typeof setTimeout>|null>(null);
 const cancel=()=>{if(timer.current)clearTimeout(timer.current);};
 const show=()=>{cancel();window.dispatchEvent(new CustomEvent('a-submenu-open',{detail:id}));setOpen(true);};
 const leave=()=>{cancel();if(panel.current?.contains(document.activeElement))return;timer.current=setTimeout(()=>setOpen(false),180);};
 useEffect(()=>()=>cancel(),[]);
 useEffect(()=>{const closeOther=(event:Event)=>{if((event as CustomEvent).detail!==id){cancel();setOpen(false);}};window.addEventListener('a-submenu-open',closeOther);return()=>window.removeEventListener('a-submenu-open',closeOther);},[id]);
 useLayoutEffect(()=>{if(!open)return;const place=()=>{const anchor=trigger.current?.getBoundingClientRect(),menu=panel.current?.getBoundingClientRect();if(!anchor||!menu)return;const right=anchor.right+6;const origin=positioning==='absolute'?trigger.current?.parentElement?.getBoundingClientRect():null;setPosition({left:Math.max(6,right+menu.width<=window.innerWidth-6?right:anchor.left-menu.width-6)-(origin?.left??0),top:Math.max(6,Math.min(anchor.top,window.innerHeight-menu.height-6))-(origin?.top??0)});};place();window.addEventListener('resize',place);return()=>window.removeEventListener('resize',place);},[open,positioning]);
 return<div className="hover-submenu" onMouseEnter={show} onMouseLeave={leave} onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))leave();}}><button ref={trigger} type="button" role={itemRole} className="menu-item submenu-trigger" aria-haspopup="menu" aria-expanded={open} onClick={show} onKeyDown={e=>{if(e.key==='ArrowRight'){e.preventDefault();show();requestAnimationFrame(()=>panel.current?.querySelector<HTMLButtonElement>('button')?.focus());}}}>{icon}<span>{label}</span><ChevronRight size={12}/></button>{open&&<div ref={panel} role="menu" aria-label={label} className="popover menu hover-submenu-panel" style={{...position,position:positioning}} onMouseEnter={cancel} onMouseLeave={leave} onKeyDown={e=>{if(e.key==='ArrowLeft'&&!(e.target instanceof HTMLInputElement)){e.preventDefault();e.stopPropagation();setOpen(false);trigger.current?.focus();}}}>{children}</div>}</div>;
}
