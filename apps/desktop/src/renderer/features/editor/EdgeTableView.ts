import { TableView } from '@tiptap/extension-table';
import { TableMap, addColumnAfter, addRowAfter } from '@tiptap/pm/tables';
import { TextSelection } from '@tiptap/pm/state';
import type { Node } from '@tiptap/pm/model';
import type { EditorView } from '@tiptap/pm/view';
export class EdgeTableView extends TableView {
 constructor(node:Node,minWidth:number,view:EditorView,attributes?:Record<string,unknown>){
  super(node,minWidth,view,attributes);
  this.dom.classList.add('edge-table');
  for(const [kind,label]of [['column','在右侧新增列'],['row','新增行（插入到顶部）']]as const){
   const button=document.createElement('button');button.type='button';button.className='table-edge table-edge-'+kind;button.textContent='＋';button.setAttribute('aria-label',label);button.dataset.tooltip=label;button.contentEditable='false';
   button.addEventListener('mousedown',event=>event.preventDefault());
   button.addEventListener('click',event=>{
    event.preventDefault();event.stopPropagation();
    let position:number|undefined;
    view.state.doc.descendants((n,pos)=>{if(n===this.node){position=pos;return false;}return true;});
    if(position===undefined)return;
    const last=TableMap.get(this.node).map.at(-1);
    if(last===undefined)return;
    view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(position+1+last+1))));
    (kind==='column'?addColumnAfter:addRowAfter)(view.state,view.dispatch);
    view.focus();
   });
   this.dom.append(button);
  }
 }
 override ignoreMutation(mutation:Parameters<TableView['ignoreMutation']>[0]){
  if(mutation.target instanceof HTMLElement&&mutation.target.closest('.table-edge'))return true;
  return super.ignoreMutation(mutation);
 }
}
