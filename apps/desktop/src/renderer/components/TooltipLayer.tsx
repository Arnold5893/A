import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
type Tip={text:string;element:HTMLElement;side:'top'|'bottom'};
function clipped(element:HTMLElement){return [element,...Array.from(element.querySelectorAll<HTMLElement>('*'))].some(item=>item instanceof HTMLElement&&(item.scrollWidth>item.clientWidth+1||item.scrollHeight>item.clientHeight+1));}
function useful(element:HTMLElement,text:string){
 const normalize=(value:string)=>value.replace(/\s+/g,' ').trim();
 const visible=normalize(element.textContent??''),label=normalize(text);
 if(!label)return false;
 if(element.hasAttribute('data-tooltip-overflow'))return clipped(element);
 return !visible.includes(label)||clipped(element);
}
export function TooltipLayer(){
 const [tip,setTip]=useState<Tip|null>(null);const [position,setPosition]=useState<{x:number;y:number}|null>(null);const ref=useRef<HTMLDivElement>(null);
 useLayoutEffect(()=>{if(!tip||!ref.current)return;const anchor=tip.element.getBoundingClientRect(),box=ref.current.getBoundingClientRect();const above=anchor.top-box.height-8,below=anchor.bottom+8;const y=tip.side==='top'?(above>=8?above:below):(below+box.height<=window.innerHeight-8?below:above);setPosition({x:Math.max(8,Math.min(anchor.left+anchor.width/2-box.width/2,window.innerWidth-box.width-8)),y:Math.max(8,Math.min(y,window.innerHeight-box.height-8))});},[tip]);
 useEffect(()=>{
  let timer:ReturnType<typeof setTimeout>|undefined;let hovered:HTMLElement|null=null,focused:HTMLElement|null=null;
  const hide=()=>{clearTimeout(timer);setTip(null);setPosition(null);};
  const elementOf=(target:EventTarget|null)=>target instanceof Element?target.closest<HTMLElement>('button,[data-tooltip],[title]'):null;
  const show=(element:HTMLElement|null)=>{
   clearTimeout(timer);
   if(!element||element.closest('[data-no-tooltip]')){hide();return;}
   let text=element.dataset.tooltip||element.getAttribute('title');
   if(!text&&element.classList.contains('menu-item')&&element.scrollWidth>element.clientWidth)text=element.textContent;
   if(!text){hide();return;}
   element.dataset.tooltip=text;element.removeAttribute('title');
   if(!useful(element,text)){hide();return;}
   timer=setTimeout(()=>{if(!element.isConnected||(hovered!==element&&focused!==element))return;const side=element.closest<HTMLElement>('[data-tooltip-side]')?.dataset.tooltipSide==='top'?'top':'bottom';setPosition(null);setTip({text:text!,element,side});},350);
  };
  const over=(event:PointerEvent)=>{const element=elementOf(event.target);if(element===hovered)return;hovered=element;show(hovered);};
  const out=(event:PointerEvent)=>{const element=elementOf(event.target);if(element&&event.relatedTarget instanceof Node&&element.contains(event.relatedTarget))return;if(hovered===element){hovered=null;show(focused);}};
  const keyboard=new WeakSet<EventTarget>();const markKey=(event:KeyboardEvent)=>{if(event.key==='Tab')keyboard.add(document.activeElement??document.body);};const focus=(event:FocusEvent)=>{focused=elementOf(event.target);if(!hovered&&focused&&keyboard.has(event.target as EventTarget))show(focused);};
  const blur=(event:FocusEvent)=>{if(focused&&event.relatedTarget instanceof Node&&focused.contains(event.relatedTarget))return;focused=null;if(!hovered)hide();};
  const moved=()=>{hide();if(hovered?.isConnected&&hovered.matches(':hover'))show(hovered);};
  document.addEventListener('keydown',markKey);document.addEventListener('pointerover',over);document.addEventListener('focusin',focus);
  document.addEventListener('pointerout',out);document.addEventListener('focusout',blur);
  document.addEventListener('pointerdown',hide);window.addEventListener('scroll',moved,true);window.addEventListener('resize',moved);
  return()=>{clearTimeout(timer);document.removeEventListener('keydown',markKey);document.removeEventListener('pointerover',over);document.removeEventListener('focusin',focus);document.removeEventListener('pointerout',out);document.removeEventListener('focusout',blur);document.removeEventListener('pointerdown',hide);window.removeEventListener('scroll',moved,true);window.removeEventListener('resize',moved);};
 },[]);
 return tip?createPortal(<div ref={ref} className="light-tooltip" role="tooltip" style={{left:position?.x??0,top:position?.y??0,visibility:position?'visible':'hidden'}}>{tip.text}</div>,document.body):null;
}
