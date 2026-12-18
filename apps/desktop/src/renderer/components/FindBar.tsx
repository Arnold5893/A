import {useEffect,useRef,useState} from 'react';
import {ArrowDown,ArrowUp,Replace,ReplaceAll,Search,X} from 'lucide-react';
import {IconButton} from './ui';
import {activeDocumentEditor,activeSearchView,documentTextMatches,replaceDocumentRanges,replaceDocumentText} from '../features/editor/document-search';
import {pageMatches,showPageMatches,clearPageMatches,type PageMatch} from './page-search';
import {displayCombo,REPLACE_SHORTCUT} from '../lib/shortcut-keys';
import './search-controls.css';

export function FindBar({open,replaceOpen,onReplaceOpenChange,onClose,focusKey=0}:{focusKey?:number;open:boolean;replaceOpen:boolean;onReplaceOpenChange:(open:boolean)=>void;onClose:()=>void}){
 const input=useRef<HTMLInputElement>(null),[text,setText]=useState(''),[replacement,setReplacement]=useState(''),[items,setItems]=useState<PageMatch[]>([]),[index,setIndex]=useState(0);
 const textRef=useRef(text),indexRef=useRef(index),itemsRef=useRef(items);textRef.current=text;indexRef.current=index;itemsRef.current=items;
 const refresh=()=>{const root=document.querySelector<HTMLElement>('.canvas');const next=root?pageMatches(root,textRef.current):[];const active=Math.min(indexRef.current,Math.max(0,next.length-1));itemsRef.current=next;setItems(next);setIndex(active);showPageMatches(next,active);};
 useEffect(()=>{if(open){input.current?.focus();input.current?.select();}},[open,replaceOpen,focusKey]);
 useEffect(()=>{
  if(!open){setText('');setItems([]);setIndex(0);clearPageMatches();return;}
  let timer=window.setTimeout(refresh,120);const schedule=()=>{clearTimeout(timer);timer=window.setTimeout(refresh,80);};
  const observer=new MutationObserver(changes=>{if(changes.some(change=>!(change.target instanceof Element?change.target:change.target.parentElement)?.closest('[data-page-find-ignore]')))schedule();});
  const root=document.querySelector('.canvas');if(root)observer.observe(root,{subtree:true,childList:true,characterData:true});
  document.addEventListener('input',schedule);window.addEventListener('a:search-editor',schedule);
  return()=>{clearTimeout(timer);observer.disconnect();document.removeEventListener('input',schedule);window.removeEventListener('a:search-editor',schedule);clearPageMatches();};
 },[open,text]);
 useEffect(()=>{if(!open)return;const close=(event:KeyboardEvent)=>{if(event.key==='Escape'&&!document.querySelector('[role="dialog"][data-state="open"]')){event.preventDefault();event.stopPropagation();onClose();}};window.addEventListener('keydown',close,true);return()=>window.removeEventListener('keydown',close,true);},[open,onClose]);
 const navigate=(step:number)=>{const matches=itemsRef.current;if(!matches.length)return;const active=(indexRef.current+step+matches.length)%matches.length;indexRef.current=active;setIndex(active);showPageMatches(matches,active);matches[active].element.scrollIntoView({block:'center',inline:'nearest'});};
 const replace=(all:boolean)=>{
  const view=activeSearchView();
  if(view){
   const current=itemsRef.current[indexRef.current];
   const ranges=all?itemsRef.current.flatMap(item=>item.replacement?[item.replacement]:[]):(current?.replacement?[current.replacement]:[]);
   if(!ranges.length)return;
   replaceDocumentRanges(view,textRef.current,replacement,ranges);
   window.setTimeout(refresh,0);
   return;
  }
  const editor=activeDocumentEditor();if(!editor)return;const selected=items[index]?.replacement;if(!all&&!selected)return;replaceDocumentText(editor,text,replacement,all?undefined:selected);window.setTimeout(refresh,0);
 };
 if(!open)return null;
 const view=activeSearchView(),editor=activeDocumentEditor(),canReplace=!!view||!!editor,replaceable=view?items.reduce((count,item)=>count+(item.replacement?1:0),0):(editor?documentTextMatches(editor.state.doc,text).length:0);
 return <div className="find-bar" role="search" aria-label="页面查找与替换" data-page-find-ignore="">
  <div className="find-row"><div className="find-input-wrap"><Search size={16}/><input ref={input} aria-label="在页面中查找" placeholder="查找…" value={text} onChange={event=>{setText(event.target.value);setIndex(0);}} onKeyDown={event=>{if(event.key==='Enter'&&!event.nativeEvent.isComposing){event.preventDefault();navigate(event.shiftKey?-1:1);}}}/><span className="find-count" aria-live="polite">{items.length?index+1:0} / {items.length}</span></div><div className="find-actions"><IconButton label="上一个匹配" disabled={!items.length} onClick={()=>navigate(-1)}><ArrowUp size={17}/></IconButton><IconButton label="下一个匹配" disabled={!items.length} onClick={()=>navigate(1)}><ArrowDown size={17}/></IconButton><IconButton label={`显示替换 (${displayCombo(REPLACE_SHORTCUT)})`} active={replaceOpen} aria-expanded={replaceOpen} onClick={()=>onReplaceOpenChange(!replaceOpen)}><Replace size={17}/></IconButton><IconButton label="关闭查找" onClick={onClose}><X size={17}/></IconButton></div></div>
  {replaceOpen&&<div className="find-row replace-row"><div className="find-input-wrap"><input aria-label="替换为" placeholder={canReplace?'替换正文…':'当前页面没有可替换的文档正文'} value={replacement} disabled={!canReplace} onChange={event=>setReplacement(event.target.value)} onKeyDown={event=>{if(event.key==='Enter'&&!event.nativeEvent.isComposing){event.preventDefault();replace(false);}}}/></div><div className="find-actions"><IconButton label="替换当前正文匹配" disabled={!items[index]?.replacement||!canReplace} onClick={()=>replace(false)}><Replace size={17}/></IconButton><IconButton label={`替换全部正文匹配 (${replaceable})`} disabled={!replaceable||!canReplace} onClick={()=>replace(true)}><ReplaceAll size={17}/></IconButton></div></div>}
 </div>;
}
