import {activeDocumentEditor,activeSearchView,documentTextMatches,textOccurrences,type TextMatch} from '../features/editor/document-search';
export type PageMatch={range?:Range;field?:HTMLInputElement|HTMLTextAreaElement;element:HTMLElement;replacement?:TextMatch};
const fieldSelector='input:not([type]),input[type=text],input[type=search],input[type=email],input[type=url],input[type=number],textarea';
const visible=(element:HTMLElement)=>!!element.getClientRects().length&&getComputedStyle(element).visibility!=='hidden'&&!element.closest('[aria-hidden=true]');
export function pageMatches(root:HTMLElement,query:string):PageMatch[]{
 if(!query)return [];
 const editor=activeDocumentEditor(),view=activeSearchView(),editable=editor?documentTextMatches(editor.state.doc,query):[];
 const groups=new Map<HTMLElement,Text[]>(),walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
 for(let node=walker.nextNode();node;node=walker.nextNode()){
  const parent=node.parentElement;if(!parent||!visible(parent)||parent.closest('script,style,textarea,input,select,[data-page-find-ignore]'))continue;
  const block=parent.closest<HTMLElement>('p,h1,h2,h3,h4,h5,h6,pre,li,td,th,button,label,time,figcaption,.cm-line')??parent;
  const nodes=groups.get(block)??[];nodes.push(node as Text);groups.set(block,nodes);
 }
 const matches:PageMatch[]=[];
 for(const [element,nodes] of groups){
  const text=nodes.map(node=>node.data).join('');
  for(const match of textOccurrences(text,query)){
   const point=(offset:number,end=false):[Text,number]=>{let before=0;for(const node of nodes){if(offset<before+node.length||end&&offset===before+node.length)return[node,offset-before];before+=node.length;}return[nodes.at(-1)!,nodes.at(-1)!.length];};
   const [start,startOffset]=point(match.from),[end,endOffset]=point(match.to,true),range=document.createRange();range.setStart(start,startOffset);range.setEnd(end,endOffset);
   let replacement:TextMatch|undefined;
   if(view){
    if(view.dom.contains(start)&&view.dom.contains(end)){try{const from=view.posAtDOM(start,startOffset),to=view.posAtDOM(end,endOffset);if(from<to&&view.state.sliceDoc(from,to).toLowerCase()===text.slice(match.from,match.to).toLowerCase())replacement={from,to};}catch{/* Widget DOM without a source range is searchable but not replaceable. */}}
   }else if(editor?.view.dom.contains(start)&&editor.view.dom.contains(end)){try{const from=editor.view.posAtDOM(start,startOffset),to=editor.view.posAtDOM(end,endOffset);replacement=editable.find(hit=>hit.from===from&&hit.to===to);}catch{/* Render-only node views are searchable but cannot be replaced. */}}
   matches.push({element,range,replacement});
  }
 }
 for(const field of root.querySelectorAll<HTMLInputElement|HTMLTextAreaElement>(fieldSelector))if(visible(field)&&!field.closest('[data-page-find-ignore]'))for(const _match of textOccurrences(field.value,query))matches.push({element:field,field});
 return matches.sort((a,b)=>a.element===b.element?0:a.element.compareDocumentPosition(b.element)&Node.DOCUMENT_POSITION_FOLLOWING?-1:1);
}
export function clearPageMatches(){CSS.highlights?.delete('page-find');CSS.highlights?.delete('page-find-current');document.querySelectorAll('[data-page-find-active]').forEach(element=>element.removeAttribute('data-page-find-active'));}
export function showPageMatches(matches:PageMatch[],active:number){
 clearPageMatches();if(!matches.length)return;
 const current=matches[active];if(current?.range&&typeof Highlight!=='undefined')CSS.highlights?.set('page-find-current',new Highlight(current.range));
 if(current?.field)current.field.dataset.pageFindActive='true';
}
