import {useEffect,useMemo,useRef,useState} from 'react';
import {EditorContent,useEditor} from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import {TableKit} from '@tiptap/extension-table';
import type {EditorNode} from '../../../../../../packages/contracts/index.js';
import {convertMarkdown} from '../../../../../../packages/editor/parse-markdown.js';
import {documentMarkdown} from '../../../../../../packages/editor/export-markdown.js';
import {DocumentImage,DocumentImageKeys} from './DocumentImage';
import {Callout,Highlight} from './Callout';
import {registerStateFlusher} from '../../lib/api';
export function TaskNotes({value,onSave,onError,label='事项说明',readonly=false,loading=false}:{value:string|null;onSave:(value:string)=>Promise<unknown>;onError:(error:Error)=>void;label?:string;readonly?:boolean;loading?:boolean}){
 const [status,setStatus]=useState<'saving'|'error'|null>(null),handlers=useRef({onSave,onError,readonly,loading});handlers.current={onSave,onError,readonly,loading};const latest=useRef(value??''),sent=useRef(value??''),timer=useRef<ReturnType<typeof setTimeout>|null>(null),composing=useRef(false),saving=useRef(false),alive=useRef(true);
 const pending=useRef<Promise<unknown>|null>(null);
 const flush=async():Promise<void>=>{if(timer.current)clearTimeout(timer.current);if(saving.current){await pending.current;return flush();}if(handlers.current.readonly||handlers.current.loading||composing.current||latest.current===sent.current)return;const text=latest.current;saving.current=true;if(alive.current)setStatus('saving');try{pending.current=handlers.current.onSave(text);await pending.current;sent.current=text;if(alive.current)setStatus(null);}catch(error){if(alive.current)setStatus('error');handlers.current.onError(error as Error);}finally{saving.current=false;if(latest.current!==text)void flush();}};
 const flushRef=useRef(flush);flushRef.current=flush;
 useEffect(()=>registerStateFlusher(async()=>{if(composing.current)throw new Error('请先完成说明文字的输入');await flushRef.current();if(!handlers.current.readonly&&!handlers.current.loading&&latest.current!==sent.current)throw new Error('说明尚未保存，请处理保存错误后再导出或备份');}),[]);
 const extensions=useMemo(()=>[StarterKit.configure({link:{openOnClick:false,protocols:['http','https','mailto']}}),TaskList,TaskItem.configure({nested:true}),TableKit.configure({table:{resizable:false}}),Callout,Highlight,DocumentImageKeys,DocumentImage.configure({onError:(message:string)=>handlers.current.onError(Error(message))})],[]);
 const editor=useEditor({extensions,content:convertMarkdown(value??'').content,editable:!readonly&&!loading,editorProps:{attributes:{class:'task-notes-editor','aria-label':label,role:'textbox','aria-multiline':'true'},handleDOMEvents:{paste:(_view,event)=>{event.stopPropagation();return false;},keydown:(_view,event)=>{event.stopPropagation();return false;},compositionstart:()=>{composing.current=true;return false;},compositionend:()=>{composing.current=false;timer.current=setTimeout(()=>void flush(),180);return false;}}},onUpdate:({editor})=>{if(handlers.current.readonly||handlers.current.loading)return;latest.current=documentMarkdown(editor.getJSON() as EditorNode,new Map()).trimEnd();if(timer.current)clearTimeout(timer.current);timer.current=setTimeout(()=>void flush(),250);},onBlur:()=>{void flush();}},[extensions]);
 useEffect(()=>{editor?.setEditable(!readonly&&!loading);},[editor,readonly,loading]);
 useEffect(()=>{if(editor&&value!==latest.current&&!saving.current&&latest.current===sent.current){latest.current=value??'';sent.current=latest.current;editor.commands.setContent(convertMarkdown(latest.current).content,{emitUpdate:false});}},[editor,value]);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;void flush();};},[]);
 return <div className={`task-notes ${readonly?'is-readonly':''}`} onContextMenu={event=>event.stopPropagation()}>{loading?<span className="muted">正在载入完整说明…</span>:<EditorContent editor={editor}/>}<span className="task-notes-status" data-error={status==='error'||undefined} role={status==='error'?'alert':undefined}>{status==='saving'?'保存中…':status==='error'?'保存失败，可继续编辑后重试':''}</span></div>;
}
