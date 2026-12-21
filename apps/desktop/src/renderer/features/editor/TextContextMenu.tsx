import type { ReactNode, KeyboardEvent } from 'react';
import { Bold, Italic, Strikethrough, Highlighter, Quote, Code, Pilcrow, List, ListOrdered, ListTodo, Image, Table, Minus, MessageSquare, Plus, Scissors, Copy, ClipboardPaste, ClipboardType, SquareDashed, Undo2, Redo2, Trash2, Check, Info, AlignLeft, AlignCenter, AlignRight, Replace } from 'lucide-react';
import { ContextCard, type CardPoint } from '../../components/ContextCard';
import { HoverSubmenu } from '../../components/HoverSubmenu';
import { bridge } from '../../lib/api';
import type { TableAction, TextEditorApi } from './TextEditor';

type Props = {
  point: CardPoint | null;
  onClose: () => void;
  api: TextEditorApi | null;
  isPlan: boolean;
  table: { from: number; row: number; col: number; cell?: boolean } | null;
  onTableAction: (action: TableAction) => void;
  onPickImage: () => void;
  onOpenTask: (taskId: string) => void;
  onError: (message: string) => void;
  onEditTaskProps: (taskId: string, point: CardPoint | null) => void;
  onSetDefaultGroup: (groupId: string) => void;
  onReferenceTask: (groupId: string) => void;
  onReplaceHabitTask: (taskId: string) => void;
};

const uid = () => crypto.randomUUID();

export function TextContextMenu({ point, onClose, api, isPlan, table, onTableAction, onPickImage, onOpenTask, onError, onEditTaskProps, onSetDefaultGroup, onReferenceTask, onReplaceHabitTask }: Props) {
  const info = api?.getContext() ?? { taskId: null, inPlan: false, groupId: null, isHabit: false, planPresentation: 'todo' as const, planTaskCount: 0, lineText: '', hasSelection: false, surface: 'document' as const, inCodeBlock: false, inCalloutHeader: false, insertBlocked: false };
  const cellMenu = !!table && table.cell === true && info.surface === 'table-cell';
  const onlyTable = !!table && !cellMenu;
  const restricted = info.inPlan || info.inCodeBlock || info.inCalloutHeader;
  const act = (action: () => unknown) => { action(); onClose(); };
  const item = (label: string, icon: ReactNode, action: () => unknown, active = false, disabled = false, shortcut?: string) => (
    <button type="button" role="menuitem" aria-label={label} className={`menu-item ${active ? 'selected' : ''}`} aria-disabled={disabled || undefined} disabled={disabled} data-no-tooltip="" onClick={() => act(action)}>
      {icon}<span className="editor-menu-label">{label}</span>{active ? <Check size={14} className="editor-menu-check" /> : shortcut ? <kbd>{shortcut}</kbd> : null}
    </button>
  );
  const clipboard = (action: 'copy' | 'cut' | 'paste' | 'pastePlain') => () => { void bridge().editClipboard(action).catch(error => onError((error as Error).message)); };
  const insertPlan = () => {
    const groupId = uid();
    const snippet = `::: plan groupId=${groupId} presentation=todo\n- [ ] \n:::`;
    api?.insertSnippet(snippet, snippet.indexOf('- [ ] ') + 6);
  };
  const keyDown = (event: KeyboardEvent) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const menu = (event.target as Element).closest('[role="menu"]');
    if (!menu) return;
    const buttons = Array.from(menu.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')).filter(button => button.closest('[role="menu"]') === menu);
    if (!buttons.length) return;
    event.preventDefault(); event.stopPropagation();
    const index = buttons.indexOf(event.target as HTMLButtonElement);
    buttons[event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length].focus();
  };
  if (!api) return null;
  return (
    <ContextCard point={point} onClose={onClose} className="editor-context-menu" preserveSelection>
      <div onKeyDown={keyDown}>
        {!table && info.taskId && <>
          {info.inPlan && info.groupId && item('新建下一条事项', <Plus size={17} />, () => api.newTaskAfter(info.taskId!))}
          {info.groupId && item('编辑本次属性', <Pilcrow size={17} />, () => act(() => onEditTaskProps(info.taskId!, point)))}
          {item('事项详情', <Info size={17} />, () => onOpenTask(info.taskId!))}
          {info.isHabit && info.groupId && item('替换为普通事项', <Replace size={17} />, () => act(() => { if (api.replaceTaskIdentity(info.taskId!)) onReplaceHabitTask(info.taskId!); }))}
          {item('删除事项', <Trash2 size={17} />, () => act(() => api.deleteCurrentLine()))}
          <div className="separator" />
        </>}
        {!table && info.groupId && <>
          <HoverSubmenu label="计划框" icon={<ListTodo size={17} />} itemRole="menuitem">
            {item('新建事项', <Plus size={17} />, () => api.addPlanTask(info.groupId!))}
            {item('设为默认计划框', <Check size={17} />, () => onSetDefaultGroup(info.groupId!))}
            {item(info.planPresentation === 'table' ? '切换为列表' : '切换为表格', <Table size={17} />, () => api.togglePlanPresentation(info.groupId!))}
            {item('引用已有事项', <Plus size={17} />, () => onReferenceTask(info.groupId!))}
            {item('转为普通清单', <ListTodo size={17} />, () => api.convertPlanToChecklist(info.groupId!))}
            <div className="separator" />
            <button type="button" role="menuitem" className="menu-item danger" data-no-tooltip="" onClick={() => act(() => { if (window.confirm(`删除计划框将移除 ${info.planTaskCount} 条事项引用，可通过撤销恢复。其他有效引用保留。`)) api.deletePlanGroup(info.groupId!); })}><Trash2 size={17} /><span className="editor-menu-label">删除计划框（{info.planTaskCount} 项）</span></button>
          </HoverSubmenu>
          <div className="separator" />
        </>}
        {table && <>
          <HoverSubmenu label="表格" icon={<Table size={17} />} itemRole="menuitem">
            {item('上方插入行', <Plus size={17} />, () => onTableAction('row-above'))}
            {item('下方插入行', <Plus size={17} />, () => onTableAction('row-below'))}
            {item('删除行', <Minus size={17} />, () => onTableAction('row-delete'))}
            <div className="separator" />
            {item('左侧插入列', <Plus size={17} />, () => onTableAction('col-left'))}
            {item('右侧插入列', <Plus size={17} />, () => onTableAction('col-right'))}
            {item('删除列', <Minus size={17} />, () => onTableAction('col-delete'))}
            <div className="separator" />
            {item('左对齐', <AlignLeft size={17} />, () => onTableAction('align-left'))}
            {item('居中对齐', <AlignCenter size={17} />, () => onTableAction('align-center'))}
            {item('右对齐', <AlignRight size={17} />, () => onTableAction('align-right'))}
            <div className="separator" />
            {item('删除表格', <Trash2 size={17} />, () => onTableAction('delete-table'))}
          </HoverSubmenu>
          {!onlyTable && <div className="separator" />}
        </>}
        {!onlyTable && !restricted && <HoverSubmenu label="文本格式" icon={<Bold size={17} />} itemRole="menuitem">
          {item('加粗', <Bold size={17} />, () => api.wrapSelection('**', '**'), false, false, 'Ctrl+B')}
          {item('倾斜', <Italic size={17} />, () => api.wrapSelection('*', '*'), false, false, 'Ctrl+I')}
          {item('删除线', <Strikethrough size={17} />, () => api.wrapSelection('~~', '~~'))}
          {item('高亮', <Highlighter size={17} />, () => api.wrapSelection('==', '=='))}
          {item('行内代码', <Code size={17} />, () => api.wrapSelection('`', '`'))}
        </HoverSubmenu>}
        {!table && !restricted && <HoverSubmenu label="段落设置" icon={<Pilcrow size={17} />} itemRole="menuitem">
          {item('无序列表', <List size={17} />, () => api.toggleLinePrefix('- '))}
          {item('有序列表', <ListOrdered size={17} />, () => api.toggleLinePrefix('1. '))}
          {item('任务列表', <ListTodo size={17} />, () => api.toggleLinePrefix('- [ ] '))}
          <div className="separator" />
          {([1, 2, 3, 4, 5, 6] as const).map(level => <span key={level}>{item(`${level}级标题`, <span className="heading-menu-icon">H{level}</span>, () => api.toggleLinePrefix('#'.repeat(level) + ' '))}</span>)}
          {item('正文', <Pilcrow size={17} />, () => api.clearLineFormat())}
          <div className="separator" />
          {item('引用', <Quote size={17} />, () => api.toggleQuote())}
          {item('代码块', <Code size={17} />, () => api.toggleCodeBlock())}
        </HoverSubmenu>}
        {!table && !restricted && !info.insertBlocked && <HoverSubmenu label="插入" icon={<Plus size={17} />} itemRole="menuitem">
          {isPlan && <>{item('计划框', <ListTodo size={17} />, insertPlan)}{info.hasSelection && item('转为计划框', <ListTodo size={17} />, () => api.convertSelectionToPlan())}<div className="separator" /></>}
          {item('图片', <Image size={17} />, onPickImage)}
          {item('标注', <MessageSquare size={17} />, () => api.insertSnippet('> [!note]\n> '))}
          {item('表格', <Table size={17} />, () => api.insertSnippet('|  |  |\n| --- | --- |\n|  |  |', 2))}
          {item('代码块', <Code size={17} />, () => api.insertSnippet('```\n\n```', 4))}
          {item('分割线', <Minus size={17} />, () => api.insertSnippet('---'))}
        </HoverSubmenu>}
        {!onlyTable && <>
          <div className="separator" />
          {item('剪切', <Scissors size={17} />, clipboard('cut'), false, !info.hasSelection, 'Ctrl+X')}
          {item('复制', <Copy size={17} />, clipboard('copy'), false, !info.hasSelection, 'Ctrl+C')}
          {item('粘贴', <ClipboardPaste size={17} />, clipboard('paste'), false, false, 'Ctrl+V')}
          {item('以纯文本形式粘贴', <ClipboardType size={17} />, clipboard('pastePlain'))}
          {item('全选', <SquareDashed size={17} />, () => api.selectAll(), false, false, 'Ctrl+A')}
          <div className="separator" />
          {item('撤销', <Undo2 size={17} />, () => api.undo())}
          {item('重做', <Redo2 size={17} />, () => api.redo())}
        </>}
        {!table && !info.inCodeBlock && !info.inCalloutHeader && <>
          <div className="separator" />
          <button type="button" role="menuitem" className="menu-item danger" data-no-tooltip="" onClick={() => act(() => api.deleteCurrentLine())}><Trash2 size={17} /><span>删除当前行</span></button>
        </>}
      </div>
    </ContextCard>
  );
}
