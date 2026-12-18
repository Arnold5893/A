import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, useApp, useAction } from '../../lib/api';
import { Modal } from '../../components/ui';
import { ContextCard, type CardPoint } from '../../components/ContextCard';
import { GroupTaskTable } from './GroupTaskTable';

export interface PlanGroupWidgetProps {
  groupId: string;
  taskIds: string[];
  unavailableIds: string[];
  attrs: Record<string, unknown>;
  updateAttrs: (patch: Record<string, unknown>) => void;
  addTask: (afterTaskId?: string, title?: string) => void;
  removeTask: (taskId: string) => void;
  convertToChecklist: () => void;
  deleteGroup: () => void;
  setDefaultGroup: () => Promise<void> | void;
  referenceTask: (taskId: string) => Promise<void> | void;
}

/** CodeMirror 计划框表格视图的 React 宿主：复用原 GroupTaskTable 与右键/列菜单。 */
export function PlanGroupWidget(props: PlanGroupWidgetProps) {
  const { groupId, taskIds, unavailableIds, attrs, updateAttrs, addTask, removeTask, convertToChecklist, deleteGroup, setDefaultGroup, referenceTask } = props;
  const { notify } = useApp();
  const { run } = useAction();
  const [menu, setMenu] = useState<CardPoint | null>(null);
  const [picker, setPicker] = useState(false);
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState<{ afterTaskId?: string; title: string } | null>(null);
  const draftRef = useRef<{ afterTaskId?: string; title: string } | null>(null);
  draftRef.current = draft;
  const draftInput = useRef<HTMLInputElement>(null);
  const draftOpen = draft !== null;
  const draftAfter = draft?.afterTaskId;
  useEffect(() => { if (draftOpen) draftInput.current?.focus(); }, [draftOpen, draftAfter]);
  const options = useQuery({ queryKey: ['taskOptions', search], queryFn: () => api<{ id: string; title: string; recordDate: string | null }[]>('taskOptions', { q: search }), enabled: picker });
  const fields = Array.isArray(attrs.tableFields) ? attrs.tableFields.map(String) : ['estimatedMinutes', 'actualSeconds'];
  const sizing = attrs.tableSizing && typeof attrs.tableSizing === 'object' && !Array.isArray(attrs.tableSizing) ? attrs.tableSizing as Record<string, number> : {};
  const order = Array.isArray(attrs.tableOrder) ? attrs.tableOrder.map(String) : [];
  const perform = async (action: () => Promise<unknown> | unknown) => {
    try { await action(); } catch (error) { notify((error as Error).message); }
  };
  const remove = async (taskId: string) => { removeTask(taskId); };
  const openDraft = (afterTaskId?: string) => setDraft({ afterTaskId, title: '' });
  const commitDraft = () => {
    const current = draftRef.current;
    if (!current) return;
    draftRef.current = null;
    setDraft(null);
    const title = current.title.replace(/[\r\n]+/g, ' ').trim();
    if (title) addTask(current.afterTaskId, title);
  };
  const add = async () => { openDraft(); };
  const draftRow = draft ? (
    <div className="plan-draft-row">
      <input
        ref={draftInput}
        className="cell-input"
        aria-label="新事项标题"
        placeholder="新事项，回车添加"
        value={draft.title}
        onChange={event => setDraft(current => current ? { ...current, title: event.target.value } : current)}
        onBlur={commitDraft}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
          if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); commitDraft(); }
          else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); draftRef.current = null; setDraft(null); }
        }}
      />
    </div>
  ) : undefined;
  return (
    <div
      className="record-group as-table prose-editor"
      contentEditable={false}
      data-group-id={groupId}
      onMouseDownCapture={event => {
        if (event.button !== 2) return;
        const target = event.target instanceof Element ? event.target : null;
        if (target?.closest('tbody tr')) return;
        event.preventDefault(); event.stopPropagation(); setMenu({ x: event.clientX, y: event.clientY });
      }}
      onContextMenuCapture={event => {
        const target = event.target instanceof Element ? event.target : null;
        if (target?.closest('tbody tr')) return;
        event.preventDefault(); event.stopPropagation(); setMenu({ x: event.clientX, y: event.clientY });
      }}
    >
      <div className="plan-frame-handle" contentEditable={false} aria-label="拖动计划框">⠿</div>
      <GroupTaskTable
        ids={taskIds}
        unavailableIds={unavailableIds}
        fields={fields}
        sizing={sizing}
        order={order}
        onViewChange={patch => updateAttrs(patch)}
        onDelete={remove}
        onAdd={add}
        onContinue={async id => { openDraft(id); }}
        draftRow={draftRow}
      />
      <ContextCard point={menu} onClose={() => setMenu(null)}>
        <button type="button" className="menu-item" onClick={() => { setMenu(null); openDraft(); }}>新建事项</button>
        <button type="button" className="menu-item" onClick={() => { setMenu(null); void run(() => Promise.resolve(setDefaultGroup())); }}>设为默认计划框</button>
        <button type="button" className="menu-item" onClick={() => { setMenu(null); updateAttrs({ presentation: 'todo' }); }}>切换为列表</button>
        <button type="button" className="menu-item" onClick={() => { setMenu(null); setPicker(true); }}>引用已有事项</button>
        <button type="button" className="menu-item" onClick={() => { setMenu(null); convertToChecklist(); }}>转为普通清单</button>
        <button type="button" className="menu-item danger" onClick={() => { if (!window.confirm(`删除计划框将移除 ${taskIds.length} 条事项引用，可通过撤销恢复。其他有效引用保留。`)) return; setMenu(null); deleteGroup(); }}>删除计划框（{taskIds.length} 项）</button>
      </ContextCard>
      <Modal open={picker} onOpenChange={setPicker} title="引用已有事项" className="search-modal reference-picker">
        <input aria-label="搜索已有事项" placeholder="搜索事项" value={search} onChange={event => setSearch(event.target.value)} />
        <div className="search-results">
          {options.data?.map(task => <button type="button" key={task.id} onClick={() => void perform(async () => { await referenceTask(task.id); setPicker(false); })}><span>{task.title}</span></button>)}
          {!options.data?.length && <p className="picker-empty">{options.isLoading ? '正在加载…' : '没有匹配的事项'}</p>}
        </div>
      </Modal>
    </div>
  );
}