import { TextSelection } from '@tiptap/pm/state';
import type { Editor } from '@tiptap/core';

/** Create a body paragraph only when the user navigates out of a frame. */
export function focusFrameBody(editor:Editor,element:HTMLElement,direction:1|-1){
 const frame=element.closest<HTMLElement>('[data-group-id]');if(!frame)return false;
 let position:number|undefined;
 editor.state.doc.descendants((node,pos)=>{if(node.type.name==='recordGroup'&&node.attrs.groupId===frame.dataset.groupId){position=pos;return false;}});
 if(position===undefined)return false;
 const node=editor.state.doc.nodeAt(position)!;const edge=direction===1?position+node.nodeSize:position;
 const adjacent=direction===1?editor.state.doc.nodeAt(edge):editor.state.doc.resolve(edge).nodeBefore;
 const tr=editor.state.tr;let caret:number;
 if(adjacent?.type.name==='paragraph')caret=direction===1?edge+1:edge-adjacent.nodeSize+1+adjacent.content.size;
 else{tr.insert(edge,editor.schema.nodes.paragraph.create());caret=edge+1;}
 tr.setSelection(TextSelection.create(tr.doc,caret));editor.view.dispatch(tr);editor.view.focus();return true;
}

/** Measure visual lines, including wrapping, using the input's actual typography. */
function measure(input:HTMLTextAreaElement){
 const style=getComputedStyle(input),mirror=document.createElement('div');
 for(const key of ['font','fontFamily','fontSize','fontWeight','fontStyle','letterSpacing','lineHeight','padding','border','boxSizing','textIndent','tabSize','wordSpacing'] as const)mirror.style[key]=style[key];
 Object.assign(mirror.style,{position:'fixed',left:'-10000px',top:'0',width:`${input.getBoundingClientRect().width}px`,whiteSpace:'pre-wrap',overflowWrap:'break-word',visibility:'hidden',pointerEvents:'none'});
 document.body.append(mirror);
 const marker=document.createElement('span');marker.textContent='\u200b';
 const point=(position:number)=>{mirror.replaceChildren(document.createTextNode(input.value.slice(0,position)),marker,document.createTextNode(input.value.slice(position)));return{x:marker.offsetLeft,y:marker.offsetTop};};
 return{point,remove:()=>mirror.remove()};
}
function chooseCaret(input:HTMLTextAreaElement,direction:1|-1,x:number){
 const m=measure(input);try{
  const length=input.value.length;const y=m.point(direction===1?0:length).y;let low=0,high=length;
  if(direction===1){while(low<high){const mid=Math.ceil((low+high)/2);if(m.point(mid).y<=y)low=mid;else high=mid-1;}high=low;low=0;}
  else{while(low<high){const mid=Math.floor((low+high)/2);if(m.point(mid).y<y)low=mid+1;else high=mid;}high=length;}
  const start=low,end=high;
  while(low<high){const mid=Math.floor((low+high)/2);if(m.point(mid).x<x)low=mid+1;else high=mid;}
  const previous=Math.max(start,low-1);let caret=Math.abs(m.point(previous).x-x)<Math.abs(m.point(low).x-x)?previous:Math.min(low,end);
  if(caret>0&&/[\uDC00-\uDFFF]/.test(input.value[caret]??''))caret--;
  return caret;
 }finally{m.remove();}
}
export function movePlanCaret(editor:Editor,event:React.KeyboardEvent<HTMLTextAreaElement>){
 if(event.nativeEvent.isComposing||event.nativeEvent.keyCode===229||event.shiftKey||event.ctrlKey||event.metaKey||event.altKey)return false;
 const input=event.currentTarget;if(input.selectionStart!==input.selectionEnd)return false;
 const vertical=event.key==='ArrowUp'||event.key==='ArrowDown',horizontal=event.key==='ArrowLeft'||event.key==='ArrowRight';if(!vertical&&!horizontal)return false;
 const direction=event.key==='ArrowDown'||event.key==='ArrowRight'?1:-1;const position=input.selectionStart;
 let x=0;
 if(vertical){const m=measure(input);try{const p=m.point(position);if(p.y!==m.point(direction===1?input.value.length:0).y)return false;x=p.x;}finally{m.remove();}}
 else if(position!==(direction===1?input.value.length:0))return false;
 const frame=input.closest('.record-group');if(!frame)return false;
 const inputs=[...frame.querySelectorAll<HTMLTextAreaElement>('textarea.task-title,.plan-draft textarea')].filter(el=>!el.disabled&&el.getClientRects().length>0);
 const target=inputs[inputs.indexOf(input)+direction];event.preventDefault();event.stopPropagation();
 if(target){const caret=vertical?chooseCaret(target,direction,x):direction===1?0:target.value.length;target.focus({preventScroll:true});target.setSelectionRange(caret,caret);target.scrollIntoView({block:'nearest'});return true;}
 return focusFrameBody(editor,input,direction);
}
