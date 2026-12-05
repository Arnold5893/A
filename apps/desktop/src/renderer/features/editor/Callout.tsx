import { Mark, Node, mergeAttributes } from '@tiptap/core';
import { NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react';
import { useEffect, useRef, useState } from 'react';

function CalloutView({node,updateAttributes}:NodeViewProps){
  const [picker,setPicker]=useState(false);
  const iconArea=useRef<HTMLDivElement>(null);
  useEffect(()=>{if(!picker)return;const outside=(event:PointerEvent)=>{if(!iconArea.current?.contains(event.target as globalThis.Node))setPicker(false);};const escape=(event:KeyboardEvent)=>{if(event.key==='Escape')setPicker(false);};document.addEventListener('pointerdown',outside,true);document.addEventListener('keydown',escape);return()=>{document.removeEventListener('pointerdown',outside,true);document.removeEventListener('keydown',escape);};},[picker]);
  return <NodeViewWrapper className="document-callout" data-type="callout" data-icon={node.attrs.icon}>
    <div ref={iconArea} className="callout-icon-area" contentEditable={false}>
      <button type="button" className="callout-icon" aria-label="标注图标" aria-expanded={picker} onClick={()=>setPicker(value=>!value)}>{node.attrs.icon}</button>
      {picker&&<div className="callout-icon-picker" role="group" aria-label="选择标注图标" onKeyDown={event=>{if(event.key==='Escape'){event.stopPropagation();setPicker(false);}}}>
        {['💡','📌','ℹ️','✅','⚠️','📝','⭐','❗'].map(icon=><button type="button" key={icon} aria-label={`使用图标 ${icon}`} onClick={()=>{updateAttributes({icon});setPicker(false);}}>{icon}</button>)}
      </div>}
    </div>
    <NodeViewContent className="callout-body" data-callout-body=""/>
  </NodeViewWrapper>;
}
export const Callout=Node.create({
  name:'callout',group:'block',content:'block+',defining:true,
  addAttributes(){return {icon:{default:'💡',parseHTML:element=>element.getAttribute('data-icon')?.slice(0,32)||'💡',renderHTML:()=>({})}};},
  parseHTML(){return [{tag:'aside[data-type="callout"]',contentElement:'[data-callout-body]'}];},
  renderHTML({node,HTMLAttributes}){return ['aside',mergeAttributes(HTMLAttributes,{'data-type':'callout','data-icon':node.attrs.icon,class:'document-callout'}),['span',{'data-callout-icon':'',contenteditable:'false'},node.attrs.icon],['div',{'data-callout-body':''},0]];},
  addNodeView(){return ReactNodeViewRenderer(CalloutView);},
});
export const Highlight=Mark.create({
  name:'highlight',
  parseHTML(){return [{tag:'mark'}];},
  renderHTML(){return ['mark',{class:'document-highlight'},0];},
  addKeyboardShortcuts(){return {'Mod-Shift-h':()=>this.editor.commands.toggleMark(this.name)};},
});
