import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
export function TooltipLayer(){
 const [tip,setTip]=useState<{text:string;x:number;y:number}|null>(null);
 useEffect(()=>{
  let timer:ReturnType<typeof setTimeout>|undefined;
  const hide=()=>{clearTimeout(timer);setTip(null);};
  const show=(event:Event)=>{
   const element=(event.target as Element|null)?.closest<HTMLElement>('button,[data-tooltip],[title]');
   if(!element)return;
   let text=element.dataset.tooltip||element.getAttribute('title');
   if(!text&&element.classList.contains('menu-item')&&element.scrollWidth>element.clientWidth)text=element.textContent;
   if(!text)return;
   element.dataset.tooltip=text;element.removeAttribute('title');
   clearTimeout(timer);timer=setTimeout(()=>{const rect=element.getBoundingClientRect();setTip({text:text!,x:Math.max(8,Math.min(rect.left,window.innerWidth-280)),y:rect.bottom+8});},350);
  };
  document.addEventListener('pointerover',show);document.addEventListener('focusin',show);
  document.addEventListener('pointerout',hide);document.addEventListener('focusout',hide);
  document.addEventListener('pointerdown',hide);window.addEventListener('scroll',hide,true);
  return()=>{clearTimeout(timer);document.removeEventListener('pointerover',show);document.removeEventListener('focusin',show);document.removeEventListener('pointerout',hide);document.removeEventListener('focusout',hide);document.removeEventListener('pointerdown',hide);window.removeEventListener('scroll',hide,true);};
 },[]);
 return tip?createPortal(<div className="light-tooltip" role="tooltip" style={{left:tip.x,top:tip.y}}>{tip.text}</div>,document.body):null;
}
