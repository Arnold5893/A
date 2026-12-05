import type { Editor } from '@tiptap/react';
import type { ReactNode, KeyboardEvent } from 'react';
import { Bold, Italic, Strikethrough, Highlighter, Pilcrow, List, ListOrdered, ListTodo, Image, Table, CalendarDays, Columns2, Columns3, Code, Minus, MessageSquare, Plus, Scissors, Copy, ClipboardPaste, ClipboardType, SquareDashed, Undo2, Redo2, Trash2, Check } from 'lucide-react';
import { ContextCard, type CardPoint } from '../../components/ContextCard';
import { HoverSubmenu } from '../../components/HoverSubmenu';
import { bridge } from '../../lib/api';
type Props={editor:Editor;point:CardPoint|null;onClose:()=>void;onInsert:(kind:string)=>void;onDelete:()=>void;blockName:string;isPlan:boolean;onTaskDetails?:()=>void;onError:(message:string)=>void};
export function EditorContextMenu({editor,point,onClose,onInsert,onDelete,blockName,isPlan,onTaskDetails,onError}:Props){
  const act=(action:()=>unknown)=>{action();onClose();};
  const item=(label:string,icon:ReactNode,action:()=>unknown,active=false,disabled=false,shortcut?:string)=><button type="button" role="menuitem" aria-label={label} className={`menu-item ${active?'selected':''}`} aria-disabled={disabled||undefined} disabled={disabled} data-no-tooltip="" onClick={()=>act(action)}>{icon}<span className="editor-menu-label">{label}</span>{active?<Check size={14} className="editor-menu-check"/>:shortcut?<kbd>{shortcut}</kbd>:null}</button>;
  const format=(name:string)=>()=>editor.chain().focus().toggleMark(name).run();
  const clipboard=(action:'copy'|'cut'|'paste'|'pastePlain')=>()=>{editor.view.focus();void bridge().editClipboard(action).catch(error=>onError((error as Error).message));};
  const insert=(kind:string)=>()=>onInsert(kind);
  const keyDown=(event:KeyboardEvent)=>{
    if(!['ArrowDown','ArrowUp','Home','End'].includes(event.key))return;
    const menu=(event.target as Element).closest('[role="menu"]');if(!menu)return;
    const buttons=Array.from(menu.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')).filter(button=>button.closest('[role="menu"]')===menu);
    if(!buttons.length)return;event.preventDefault();event.stopPropagation();const index=buttons.indexOf(event.target as HTMLButtonElement);
    buttons[event.key==='Home'?0:event.key==='End'?buttons.length-1:(index+(event.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length].focus();
  };
  return <ContextCard point={point} onClose={onClose} className="editor-context-menu" preserveSelection><div onKeyDown={keyDown}>
    {onTaskDetails&&<>{item('事项详情',<ListTodo size={17}/>,onTaskDetails)}<div className="separator"/></>}
    <HoverSubmenu label="文本格式" icon={<Bold size={17}/>} itemRole="menuitem">
      {item('加粗',<Bold size={17}/>,format('bold'),editor.isActive('bold'),false,'Ctrl+B')}
      {item('倾斜',<Italic size={17}/>,format('italic'),editor.isActive('italic'),false,'Ctrl+I')}
      {item('删除线',<Strikethrough size={17}/>,format('strike'),editor.isActive('strike'))}
      {item('高亮',<Highlighter size={17}/>,format('highlight'),editor.isActive('highlight'))}
    </HoverSubmenu>
    <HoverSubmenu label="段落设置" icon={<Pilcrow size={17}/>} itemRole="menuitem">
      {item('无序列表',<List size={17}/>,()=>editor.chain().focus().toggleBulletList().run(),editor.isActive('bulletList'))}
      {item('有序列表',<ListOrdered size={17}/>,()=>editor.chain().focus().toggleOrderedList().run(),editor.isActive('orderedList'))}
      {item('任务列表',<ListTodo size={17}/>,()=>editor.chain().focus().toggleTaskList().run(),editor.isActive('taskList'))}
      <div className="separator"/>
      {([1,2,3,4,5,6] as const).map(level=><span key={level}>{item(`${level}级标题`,<span className="heading-menu-icon">H{level}</span>,()=>editor.chain().focus().toggleHeading({level}).run(),editor.isActive('heading',{level}))}</span>)}
      {item('正文',<Pilcrow size={17}/>,()=>editor.chain().focus().setParagraph().run(),editor.isActive('paragraph'))}
      <div className="separator"/>{item('引用',<span className="blockquote-menu-icon" aria-hidden="true">&gt;</span>,()=>editor.chain().focus().toggleBlockquote().run(),editor.isActive('blockquote'))}
    </HoverSubmenu>
    <HoverSubmenu label="插入" icon={<Plus size={17}/>} itemRole="menuitem">
      {isPlan&&<>{item('计划框',<ListTodo size={17}/>,insert('recordGroup'))}{!editor.state.selection.empty&&item('转为计划框',<ListTodo size={17}/>,insert('convertPlan'))}<div className="separator"/></>}
      {item('图片',<Image size={17}/>,insert('image'))}{item('标注',<MessageSquare size={17}/>,insert('callout'))}
      {item('表格',<Table size={17}/>,insert('table'))}{item('代码块',<Code size={17}/>,insert('codeBlock'))}{item('分割线',<Minus size={17}/>,insert('horizontalRule'))}
      <div className="separator"/>{item('日历',<CalendarDays size={17}/>,insert('calendarView'))}{item('二栏',<Columns2 size={17}/>,insert('columns2'))}{item('三栏',<Columns3 size={17}/>,insert('columns3'))}
    </HoverSubmenu>
    <div className="separator"/>
    {item('剪切',<Scissors size={17}/>,clipboard('cut'),false,editor.state.selection.empty,'Ctrl+X')}
    {item('复制',<Copy size={17}/>,clipboard('copy'),false,editor.state.selection.empty,'Ctrl+C')}
    {item('粘贴',<ClipboardPaste size={17}/>,clipboard('paste'),false,false,'Ctrl+V')}
    {item('以纯文本形式粘贴',<ClipboardType size={17}/>,clipboard('pastePlain'))}
    {item('全选',<SquareDashed size={17}/>,()=>editor.chain().focus().selectAll().run(),false,false,'Ctrl+A')}
    <div className="separator"/>
    {item('撤销',<Undo2 size={17}/>,()=>editor.chain().focus().undo().run(),false,!editor.can().undo())}
    {item('重做',<Redo2 size={17}/>,()=>editor.chain().focus().redo().run(),false,!editor.can().redo())}
    <div className="separator"/><button type="button" role="menuitem" className="menu-item danger" data-no-tooltip="" onClick={()=>act(onDelete)}><Trash2 size={17}/><span>删除{blockName}</span></button>
  </div></ContextCard>;
}
