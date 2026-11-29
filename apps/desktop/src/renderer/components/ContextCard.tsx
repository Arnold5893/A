import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
export type CardPoint = { x: number; y: number };
export function ContextCard({point,onClose,children}:{point:CardPoint|null;onClose:()=>void;children:ReactNode}){
 const ref=useRef<HTMLDivElement>(null);
 const [position,setPosition]=useState(point);
 useLayoutEffect(()=>{if(!point)return;const bounds=ref.current?.getBoundingClientRect();setPosition({x:Math.max(6,Math.min(point.x,window.innerWidth-(bounds?.width??143)-6)),y:Math.max(6,Math.min(point.y,window.innerHeight-(bounds?.height??200)-6))});},[point]);
 useEffect(()=>{if(!point)return;const close=(e:PointerEvent)=>{if(!ref.current?.contains(e.target as Node))onClose();};const key=(e:KeyboardEvent)=>{if(e.key==='Escape')onClose();};window.addEventListener('pointerdown',close,true);window.addEventListener('keydown',key);return()=>{window.removeEventListener('pointerdown',close,true);window.removeEventListener('keydown',key);};},[point,onClose]);
 if(!point)return null;
 return createPortal(<div ref={ref} role="menu" className="popover menu context-card" style={{left:position?.x??point.x,top:position?.y??point.y,pointerEvents:'auto'}} onContextMenu={e=>e.preventDefault()}>{children}</div>,document.body);
}
