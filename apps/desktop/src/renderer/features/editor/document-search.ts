import type {Editor} from '@tiptap/core';
import type {Node} from '@tiptap/pm/model';
import {closeHistory} from '@tiptap/pm/history';
import type {EditorView} from '@codemirror/view';
export type TextMatch={from:number;to:number};
let active:Editor|null=null;
let activeView:EditorView|null=null;
export const activeDocumentEditor=()=>active&&!active.isDestroyed?active:null;
export const activeSearchView=()=>activeView&&activeView.dom.isConnected?activeView:null;
export function registerSearchEditor(editor:Editor){active=editor;window.dispatchEvent(new Event('a:search-editor'));return()=>{if(active===editor){active=null;window.dispatchEvent(new Event('a:search-editor'));}};}
export function registerSearchView(view:EditorView){activeView=view;window.dispatchEvent(new Event('a:search-editor'));return()=>{if(activeView===view){activeView=null;window.dispatchEvent(new Event('a:search-editor'));}};}
export function replaceDocumentRanges(view:EditorView,query:string,replacement:string,ranges:TextMatch[]){
 if(!query)return 0;
 const lower=query.toLowerCase();
 const changes=ranges
  .filter(range=>range.from>=0&&range.to<=view.state.doc.length&&range.from<range.to&&view.state.sliceDoc(range.from,range.to).toLowerCase()===lower)
  .sort((a,b)=>b.from-a.from)
  .map(range=>({from:range.from,to:range.to,insert:replacement}));
 if(!changes.length)return 0;
 view.dispatch({changes});
 return changes.length;
}
export function textOccurrences(text:string,query:string){
 if(!query)return [];
 const pattern=new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'giu');
 return Array.from(text.matchAll(pattern),match=>({from:match.index!,to:match.index!+match[0].length}));
}
/** Business task frames and references have their own identity and must never be batch-renamed. */
export function documentTextMatches(doc:Node,query:string):TextMatch[]{
 const matches:TextMatch[]=[];if(!query)return matches;
 doc.descendants((node,pos)=>{
  if(['recordGroup','taskReference','habitDefinition','calendarView','recordView','documentCollection','childDocument'].includes(node.type.name)||node.attrs.taskId)return false;
  if(node.isTextblock){for(const match of textOccurrences(node.textBetween(0,node.content.size,'','\uFFFC'),query))matches.push({from:pos+1+match.from,to:pos+1+match.to});return false;}
 });return matches;
}
export function replaceDocumentText(editor:Editor,query:string,replacement:string,selected?:TextMatch){
 if(editor.isDestroyed||!editor.isEditable||editor.view.composing)return 0;
 const matches=documentTextMatches(editor.state.doc,query).filter(match=>!selected||match.from===selected.from&&match.to===selected.to);if(!matches.length)return 0;
 const tr=editor.state.tr;for(const match of [...matches].reverse())tr.insertText(replacement,match.from,match.to);
 editor.view.dispatch(closeHistory(tr));editor.view.dispatch(closeHistory(editor.state.tr));return matches.length;
}
