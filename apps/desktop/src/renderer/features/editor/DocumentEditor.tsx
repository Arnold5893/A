import { PlanHabitNotice } from '../../components/PlanHabitNotice';
import { dailyPlanDescription } from '../../../../../../packages/date/daily-title.js';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type CardPoint } from '../../components/ContextCard';
import { createPortal } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { QueryClientProvider, useQuery } from '@tanstack/react-query';
import { Check, CloudOff, MoreHorizontal, Trash2 } from 'lucide-react';
import type { DocumentDTO, EditorNode, TaskDTO, TreeNode } from '../../../../../../packages/contracts/index.js';
import {
  MARKDOWN_SOURCE_ATTR,
  fromText,
  markdownSourceOf,
  reconcilePlanTaskTitles,
  toText,
  withMarkdownSource,
} from '../../../../../../packages/editor/project.js';
import {
  api,
  AppContext,
  bridge,
  cacheTasks,
  invalidate,
  patchTask,
  queryClient,
  registerDocumentFlusher,
  useAction,
  useApp,
} from '../../lib/api';
import { IconButton, LoadState, Menu, Modal } from '../../components/ui';
import { TextEditor, type TextEditorApi } from './TextEditor';
import { TextContextMenu } from './TextContextMenu';
import { PlanGroupWidget } from './PlanGroupWidget';
import { TaskNotes } from './TaskNotes';
import { preparePlanSave, planReferences } from './plan-drafts';
import '../../editor-menu.css';
import { IMAGE_ACCEPT } from '../../../../../../packages/contracts/images.js';

const uid = () => crypto.randomUUID();
const titleMap = (tasks: TaskDTO[]) => new Map(tasks.map(task => [task.id, task.title]));

/** 草稿也只需要保留权威源文本；派生树在真正保存时再生成。 */
function draftContent(source: string): EditorNode {
  return { type: 'doc', attrs: { [MARKDOWN_SOURCE_ATTR]: source }, content: [] };
}

function sourceOfContent(content: EditorNode, tasks: TaskDTO[]): string {
  const titles = titleMap(tasks);
  const persisted = markdownSourceOf(content);
  const base = persisted ?? toText(content, { taskTitle: id => titles.get(id) });
  return persisted === null ? base : reconcilePlanTaskTitles(base, titles);
}

function sourceOfDraft(content: EditorNode, tasks: TaskDTO[]): string {
  return markdownSourceOf(content) ?? toText(content, { taskTitle: id => titleMap(tasks).get(id) });
}

export function DocumentEditor({ node }: { node: TreeNode }) {
  const { notify, navigate, refresh } = useApp();
  const { run } = useAction();
  const query = useQuery({ queryKey: ['document', node.id], queryFn: () => api<DocumentDTO>('document', { id: node.id }) });
  if (!query.data) return <LoadState error={query.error} retry={() => void query.refetch()} />;
  return <EditorLoaded key={node.id} node={node} initial={query.data} notify={notify} navigate={navigate} refresh={refresh} run={run} />;
}

type LoadedProps = {
  node: TreeNode;
  initial: DocumentDTO;
  notify: (value: string) => void;
  navigate: ReturnType<typeof useApp>['navigate'];
  refresh: () => Promise<unknown>;
  run: ReturnType<typeof useAction>['run'];
};

function EditorLoaded({ node, initial, notify, navigate, refresh, run }: LoadedProps) {
  const app = useApp();
  const { openTask, nodes, bootstrap } = app;

  const imageInput = useRef<HTMLInputElement>(null);
  const imagePosition = useRef<number | null>(null);
  const chooseImages = (position: number) => { imagePosition.current = position; imageInput.current?.click(); };

  const unavailableTaskIds = useMemo(() => {
    const live = new Set((queryClient.getQueryData<DocumentDTO>(['document', node.id]) ?? initial).tasks.map(task => task.id));
    const absent: string[] = [];
    const scan = (current: EditorNode) => {
      if ((current.type === 'taskReference' || current.type === 'taskItem') && typeof current.attrs?.taskId === 'string' && !live.has(current.attrs.taskId)) absent.push(current.attrs.taskId);
      current.content?.forEach(scan);
    };
    scan(initial.content);
    return absent;
  }, [initial.content, initial.tasks, node.id]);

  const [actionsTarget, setActionsTarget] = useState<HTMLElement | null>(null);
  useEffect(() => { setActionsTarget(document.getElementById('document-actions-slot')); }, []);

  const [propsTask, setPropsTask] = useState<{ taskId: string; point: CardPoint | null; anchor: { left: number; top: number; width: number } | null } | null>(null);
  const propsPanel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!propsTask) return;
    const close = (event: PointerEvent) => { if (!propsPanel.current?.contains(event.target as Node)) setPropsTask(null); };
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') setPropsTask(null); };
    window.addEventListener('pointerdown', close, true);
    window.addEventListener('keydown', key);
    return () => { window.removeEventListener('pointerdown', close, true); window.removeEventListener('keydown', key); };
  }, [propsTask]);

  const [referenceGroup, setReferenceGroup] = useState<string | null>(null);
  const [referenceSearch, setReferenceSearch] = useState('');
  const referenceOptions = useQuery({
    queryKey: ['taskOptions', referenceSearch],
    queryFn: () => api<{ id: string; title: string; recordDate: string | null }[]>('taskOptions', { q: referenceSearch }),
    enabled: !!referenceGroup,
  });

  const [doc, setDoc] = useState(initial);
  const [settingsPending, setSettingsPending] = useState(false);
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'failed' | 'dirty'>('saved');
  const [contextPoint, setContextPoint] = useState<CardPoint | null>(null);
  const [tableContext, setTableContext] = useState<{ from: number; row: number; col: number; cell: boolean } | null>(null);
  const [draftFound, setDraftFound] = useState<{ source: string; version: number } | null>(null);
  const [taskRev, setTaskRev] = useState(0);
  const [initialSource] = useState(() => sourceOfContent(initial.content, initial.tasks));

  const version = useRef(initial.version);
  const dirty = useRef(false);
  const paused = useRef(false);
  const pending = useRef<Promise<void> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mounted = useRef(true);
  const lastDoc = useRef(initial);
  const titleBaseline = useRef(titleMap(initial.tasks));
  const extraDeleted = useRef(new Set<string>());
  const textApi = useRef<TextEditorApi | null>(null);

  const tasksById = useMemo(() => new Map(doc.tasks.map(task => [task.id, task])), [doc.tasks]);
  const taskMap = useRef(tasksById);
  taskMap.current = tasksById;
  const taskFor = useCallback((id: string): TaskDTO | undefined => queryClient.getQueryData<TaskDTO>(['task', id]) ?? taskMap.current.get(id), []);

  const save = useCallback(async () => {
    if (pending.current) await pending.current;
    if (!dirty.current || paused.current || !textApi.current) return;
    if (textApi.current.isComposing()) {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void save(), 150);
      return;
    }

    // 任务标题是任务库的事实；源文本里的标题只是可编辑缓存。外部改了标题而这里没改过时，
    // 先把缓存同步到数据库，避免下一次保存把旧标题当成草稿写回任务库。
    const titleUpdates = new Map<string, string>();
    for (const ref of textApi.current.getPlanTaskTitles()) {
      const task = taskFor(ref.taskId);
      const baseline = titleBaseline.current.get(ref.taskId);
      if (task && baseline !== undefined && ref.title === baseline && ref.title !== task.title) titleUpdates.set(ref.taskId, task.title);
    }
    if (titleUpdates.size) textApi.current.reconcilePlanTaskTitles(titleUpdates);

    const previousRefs = planReferences(lastDoc.current.content);
    const source = textApi.current.getText();
    const next = fromText(source, {
      previous: lastDoc.current.content,
      taskTitle: id => taskFor(id)?.title,
      taskVersion: id => taskFor(id)?.version,
    });
    const { content, titles, incomplete } = preparePlanSave(next, previousRefs);
    if (incomplete) return;

    // 新写入的事项行先补上 ^t= 身份，再组装保存请求，避免保存期间继续输入导致身份漂移。
    if (titles.size) textApi.current.anchorTasks([...titles.entries()].map(([taskId, title]) => ({ taskId, title })));
    const finalSource = textApi.current.getText();
    const marked = withMarkdownSource(content, finalSource);
    const currentRefs = planReferences(marked);
    const deletedTaskIds = [...extraDeleted.current].filter(id => previousRefs.has(id) && !currentRefs.has(id));

    dirty.current = false;
    setSaveStatus('saving');
    const operation = (async () => {
      try {
        const result = await api<DocumentDTO>('saveDocument', {
          id: node.id,
          content: marked,
          deletedTaskIds,
          schemaVersion: 1,
          expectedVersion: version.current,
          clientMutationId: uid(),
        });
        version.current = Math.max(version.current, result.version);
        cacheTasks(result.tasks ?? []);
        // 如果保存期间任务库里的标题被其他操作改了，而这里仍是保存前的旧标题，
        // 以刚返回的任务库标题为准把源文本缓存补齐，避免下一次保存把它当成用户草稿写回去。
        const staleTitles = new Map<string, string>();
        for (const ref of textApi.current?.getPlanTaskTitles() ?? []) {
          const savedTask = result.tasks?.find(task => task.id === ref.taskId);
          const baseline = titleBaseline.current.get(ref.taskId);
          if (savedTask && baseline !== undefined && ref.title === baseline && ref.title !== savedTask.title) staleTitles.set(ref.taskId, savedTask.title);
        }
        if (staleTitles.size) textApi.current?.reconcilePlanTaskTitles(staleTitles);
        lastDoc.current = result;
        lastDoc.current.content = withMarkdownSource(result.content, textApi.current?.getText() ?? finalSource);
        extraDeleted.current.clear();
        titleBaseline.current = titleMap(result.tasks ?? []);
        invalidate();
        if (mounted.current) {
          setDoc(result);
          setTaskRev(value => value + 1);
          setSaveStatus(dirty.current ? 'dirty' : 'saved');
        }
        const currentSource = textApi.current?.getText() ?? finalSource;
        if (!dirty.current && !textApi.current?.hasPendingPlanDraft()) await bridge().draft.clear(node.id);
        else await bridge().draft.write(node.id, { content: draftContent(currentSource), version: version.current });
      } catch (error) {
        dirty.current = true;
        paused.current = true;
        if (mounted.current) {
          setSaveStatus('failed');
          notify((error as Error).message);
        }
        try { await bridge().draft.write(node.id, { content: draftContent(textApi.current?.getText() ?? finalSource), version: version.current }); } catch { /* 草稿失败时至少保留内存状态 */ }
      }
    })();
    pending.current = operation;
    await operation;
    pending.current = null;
  }, [node.id, notify, taskFor]);

  const handleTextChange = useCallback((value: string) => {
    dirty.current = true;
    if (!paused.current) setSaveStatus('dirty');
    if (timer.current) clearTimeout(timer.current);
    void bridge().draft.write(node.id, { content: draftContent(value), version: version.current }).catch(error => notify((error as Error).message));
    timer.current = setTimeout(() => void save(), 700);
  }, [node.id, notify, save]);

  useEffect(() => registerDocumentFlusher(node.id, async () => {
    await save();
    if (dirty.current) throw new Error('请先保存或处理文档草稿后再继续操作');
  }), [node.id, save]);

  /**
   * 服务端版本更新时整体接管；同一个版本只更新任务元数据。
   * 任务标题变化不会重建源文本，除非源文本里的标题仍是上一版数据库标题（没有用户编辑）。
   */
  useEffect(() => {
    if (initial.version < version.current) return;
    cacheTasks(initial.tasks);
    const live = new Set(initial.tasks.map(task => task.id));
    const check = (current: EditorNode) => {
      if ((current.type === 'taskReference' || current.type === 'taskItem') && current.attrs?.taskId && !live.has(String(current.attrs.taskId))) queryClient.setQueryData(['task', String(current.attrs.taskId)], null);
      current.content?.forEach(check);
    };
    check(initial.content);

    if (initial.version > version.current) {
      if (pending.current || dirty.current || !textApi.current) return;
      version.current = initial.version;
      lastDoc.current = initial;
      const source = sourceOfContent(initial.content, initial.tasks);
      textApi.current.setText(source);
      titleBaseline.current = titleMap(initial.tasks);
      setDoc(initial);
      setTaskRev(value => value + 1);
      return;
    }

    if (!textApi.current) return;
    const refs = textApi.current.getPlanTaskTitles();
    const titles = titleMap(initial.tasks);
    const updates = new Map<string, string>();
    for (const ref of refs) {
      const currentTitle = titles.get(ref.taskId);
      const baseline = titleBaseline.current.get(ref.taskId);
      if (currentTitle !== undefined && baseline !== undefined && ref.title === baseline && ref.title !== currentTitle) updates.set(ref.taskId, currentTitle);
    }
    if (updates.size) textApi.current.reconcilePlanTaskTitles(updates);
    if (updates.size) setTaskRev(value => value + 1);
    titleBaseline.current = titles;
    setDoc(previous => ({
      ...previous,
      tasks: initial.tasks,
      groups: initial.groups,
      includeHabits: initial.includeHabits,
      calendarDefault: initial.calendarDefault,
      recordsDefault: initial.recordsDefault,
      habitIssues: initial.habitIssues,
    }));
  }, [initial]);

  useEffect(() => {
    mounted.current = true;
    void bridge().draft.read(node.id).then(found => {
      if (!found) return;
      const source = sourceOfDraft(found.content, initial.tasks);
      if (source !== initialSource) setDraftFound({ source, version: found.version });
    });
    const key = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key === 's') {
        event.preventDefault();
        paused.current = false;
        void save();
      }
    };
    window.addEventListener('keydown', key, true);
    return () => {
      mounted.current = false;
      if (timer.current) clearTimeout(timer.current);
      void save();
      window.removeEventListener('keydown', key, true);
    };
    // 只在文档身份变化时重新绑定。save 通过闭包内的 ref 读取最新状态。
  }, [node.id]);

  const reload = async () => {
    const result = await api<DocumentDTO>('document', { id: node.id });
    cacheTasks(result.tasks);
    version.current = result.version;
    lastDoc.current = result;
    const source = sourceOfContent(result.content, result.tasks);
    textApi.current?.setText(source);
    titleBaseline.current = titleMap(result.tasks);
    dirty.current = false;
    setDoc(result);
    setSaveStatus('saved');
    setTaskRev(value => value + 1);
  };

  const settings = async (patch: Record<string, unknown>) => {
    setSettingsPending(true);
    try {
      await save();
      if (dirty.current) throw new Error('请先处理保存失败');
      const result = await api<{ habitChanges: { added: number; removed: number; issues?: unknown[] } }>('documentSettings', { id: node.id, ...patch });
      await reload();
      invalidate();
      if (patch.includeHabits === true) notify(result.habitChanges.added ? `已显示 ${result.habitChanges.added} 项习惯` : result.habitChanges.issues?.length ? '存在习惯连接提示，请查看页面说明' : '已开启显示习惯，该日期暂无可显示的习惯');
      else if (patch.includeHabits === false) notify(result.habitChanges.removed ? `已隐藏当前计划的 ${result.habitChanges.removed} 项习惯，原记录已保留` : '已关闭当前计划的习惯显示');
    } finally {
      setSettingsPending(false);
    }
  };

  const propsTaskData = propsTask ? queryClient.getQueryData<TaskDTO>(['task', propsTask.taskId]) ?? taskMap.current.get(propsTask.taskId) : undefined;
  const referenceInto = async (groupId: string, taskId: string) => {
    await save();
    if (dirty.current) throw new Error('请先保存文档');
    await api('referenceTask', { id: node.id, groupId, taskId, expectedDocumentVersion: version.current });
    await reload();
    invalidate();
  };

  return (
    <>
      {actionsTarget && createPortal(
        <div className="document-top-actions">
          <span className={`save-state ${saveStatus === 'failed' ? 'error' : ''}`}>
            {saveStatus === 'saved' ? <Check size={14} /> : saveStatus === 'failed' ? <CloudOff size={15} /> : <span className="saving-dot" />}
            {saveStatus === 'saved' ? '已保存' : saveStatus === 'saving' ? '保存中' : saveStatus === 'failed' ? <button onClick={() => { paused.current = false; void save(); }}>保存失败 · 重试</button> : '待保存'}
          </span>
          <Menu trigger={<IconButton label="文档菜单"><MoreHorizontal size={20} /></IconButton>}>
            {doc.planDate && <button type="button" className={`menu-item document-toggle ${doc.includeHabits ? 'selected' : ''}`} aria-pressed={doc.includeHabits} disabled={settingsPending} onClick={() => void run(() => settings({ includeHabits: !doc.includeHabits }))}>显示习惯</button>}
            <button className="menu-item" onClick={() => void run(() => bridge().exportFile('md', node.id))}>导出 Markdown</button>
            <div className="separator" />
            <button className="menu-item danger" onClick={() => void run(async () => { await api('deleteNode', { id: node.id }); await refresh(); navigate({ kind: 'today' }); })}><Trash2 size={15} />移入回收站</button>
          </Menu>
        </div>,
        actionsTarget
      )}
      <input
        ref={imageInput}
        type="file"
        accept={IMAGE_ACCEPT}
        multiple
        hidden
        aria-label="选择图片"
        onChange={event => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = '';
          void run(() => textApi.current?.insertImages(files, imagePosition.current !== null && imagePosition.current >= 0 ? imagePosition.current : undefined) ?? Promise.resolve());
        }}
      />
      <article
        className="document-page"
        onContextMenu={event => {
          const target = event.target instanceof Element ? event.target : null;
          if (target && !target.closest('.text-editor-shell') && target.closest('input,textarea,select,button,.document-title,.daily-plan-title,.draft-banner')) return;
          if (event.defaultPrevented) return;
          event.preventDefault();
          const tableWrap = target?.closest<HTMLElement>('.cm-md-table-widget-wrap');
          const widget = target?.closest<HTMLElement>('.cm-md-table-widget') ?? tableWrap?.querySelector<HTMLElement>('.cm-md-table-widget') ?? null;
          const cell = target?.closest<HTMLElement>('.cm-md-table-cell');
          const tableHandle = target?.closest<HTMLElement>('.cm-md-table-handle');
          if (widget?.dataset.tableFrom !== undefined) {
            setTableContext({ from: Number(widget.dataset.tableFrom), row: Number(tableHandle?.dataset.row ?? cell?.dataset.row ?? 0), col: Number(tableHandle?.dataset.col ?? cell?.dataset.col ?? 0), cell: !!cell });
          } else {
            setTableContext(null);
            textApi.current?.setCursorAtPoint(event.clientX, event.clientY, event.target instanceof Node ? event.target : null);
          }
          setContextPoint({ x: event.clientX, y: event.clientY });
        }}
      >
        {doc.planDate ? (
          <div className="daily-plan-title">
            <span className="daily-plan-date" aria-label="计划日期">{doc.planDate}</span>
            <input className="page-title" aria-label="文档标题" readOnly tabIndex={-1} value={dailyPlanDescription(node.title, doc.planDate)} placeholder="" />
          </div>
        ) : (
          <div className="document-title">
            <input
              className="page-title"
              aria-label="文档标题"
              key={node.title}
              defaultValue={node.title}
              placeholder="未命名"
              onKeyDown={event => {
                if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
                const input = event.currentTarget;
                if (input.selectionStart !== input.value.length || input.selectionEnd !== input.value.length) return;
                event.preventDefault();
                textApi.current?.focus('start');
              }}
              onBlur={event => {
                const raw = event.target.value;
                if (!raw.trim()) { event.target.value = node.title; return; }
                if (raw !== node.title) void run(async () => { await api('updateNode', { id: node.id, title: raw }); await refresh(); });
              }}
            />
          </div>
        )}
        <PlanHabitNotice
          issues={initial.habitIssues ?? doc.habitIssues ?? []}
          repair={async taskId => {
            await save();
            if (dirty.current) throw new Error('请先处理文档保存失败');
            await api('repairHabit', { id: node.id, taskId, confirm: true });
            await reload();
            invalidate();
            await refresh();
          }}
        />
        {draftFound && (
          <div className="draft-banner">
            <span>发现本机未保存的草稿{draftFound.version !== version.current ? '，服务器已有新版本' : ''}</span>
            <button onClick={() => {
              textApi.current?.setText(draftFound.source);
              setDraftFound(null);
              paused.current = false;
              dirty.current = true;
              if (timer.current) clearTimeout(timer.current);
              setSaveStatus('dirty');
              timer.current = setTimeout(() => void save(), 50);
            }}>恢复草稿</button>
            <button onClick={() => { void bridge().draft.clear(node.id); setDraftFound(null); }}>放弃草稿</button>
          </div>
        )}
        {saveStatus === 'failed' && (
          <div className="draft-banner error">
            当前内容已保留为本机草稿。
            <button onClick={() => void run(async () => {
              await reload();
              dirty.current = false;
              paused.current = false;
              setSaveStatus('saved');
              notify('已载入服务器版本，本机草稿仍保留');
            })}>载入服务器版本</button>
          </div>
        )}
        <div className="editor-shell">
          <TextEditor
            documentId={node.id}
            initial={initialSource}
            taskRevision={taskRev}
            onChange={handleTextChange}
            onSave={() => { paused.current = false; void save(); }}
            onReady={api => { textApi.current = api; }}
            callbacks={{
              resolveTask: id => {
                const task = taskFor(id);
                return task ? { title: task.title, completed: task.completed === true, version: task.version, habitId: task.habitId, actualSeconds: task.actualSeconds } : undefined;
              },
              onToggleTask: (id, completed) => void run(async () => {
                await save();
                const latest = taskFor(id);
                if (!latest) return;
                await patchTask(latest, { completed });
                setTaskRev(value => value + 1);
              }),
              onOpenTask: id => void run(async () => {
                const task = taskFor(id) ?? await api<TaskDTO>('task', { id });
                openTask(task, false);
              }),
              openLink: url => { if (/^https?:\/\//i.test(url) || /^mailto:/i.test(url)) window.open(url, '_blank'); },
              onError: notify,
              resolveDocumentTitle: id => nodes.find(current => current.id === id)?.title,
              resolveHabitTitle: id => bootstrap.habits.find(habit => habit.id === id)?.title,
              markTaskDeleted: id => extraDeleted.current.add(id),
              setDefaultGroup: groupId => settings({ defaultGroupId: groupId }),
              referenceTask: (groupId, taskId) => referenceInto(groupId, taskId),
              unavailableTaskIds,
              mountPlanGroup: (container, props) => {
                const root = createRoot(container);
                root.render(
                  <QueryClientProvider client={queryClient}>
                    <AppContext.Provider value={app}>
                      <PlanGroupWidget {...props} />
                    </AppContext.Provider>
                  </QueryClientProvider>
                );
                return () => { queueMicrotask(() => { try { root.unmount(); } catch { /* 已卸载 */ } }); };
              },
            }}
          />
        </div>
      </article>

      <TextContextMenu
        point={contextPoint}
        onClose={() => { setContextPoint(null); setTableContext(null); }}
        api={textApi.current}
        isPlan={!!doc.planDate}
        table={tableContext}
        onTableAction={action => { if (!tableContext) return; textApi.current?.tableAction(tableContext.from, action, tableContext.row, tableContext.col); }}
        onPickImage={() => chooseImages(-1)}
        onOpenTask={id => void run(async () => {
          const task = taskFor(id) ?? await api<TaskDTO>('task', { id });
          openTask(task, false);
        })}
        onError={notify}
        onEditTaskProps={(taskId, point) => void run(async () => {
          const line = point ? document.elementsFromPoint(point.x, point.y).map(element => element.closest('.cm-line')).find(Boolean) : null;
          const rect = line?.getBoundingClientRect();
          const task = await api<TaskDTO>('task', { id: taskId });
          cacheTasks([task]);
          setContextPoint(null);
          setPropsTask({ taskId, point, anchor: rect ? { left: rect.left, top: rect.bottom + 4, width: Math.max(320, rect.width) } : null });
        })}
        onSetDefaultGroup={groupId => void run(() => settings({ defaultGroupId: groupId }))}
        onReferenceTask={groupId => { setContextPoint(null); setReferenceSearch(''); setReferenceGroup(groupId); }}
        onReplaceHabitTask={taskId => { extraDeleted.current.add(taskId); void save(); }}
      />
      {propsTask && propsTaskData && (
        <div
          ref={propsPanel}
          className="plan-props-popover plan-inline-properties"
          role="dialog"
          aria-label="本次属性"
          style={{
            left: Math.max(12, Math.min(propsTask.anchor?.left ?? propsTask.point?.x ?? 120, window.innerWidth - (propsTask.anchor?.width ?? 380) - 12)),
            top: Math.max(12, Math.min(propsTask.anchor?.top ?? propsTask.point?.y ?? 120, window.innerHeight - 340)),
            width: propsTask.anchor?.width ?? 380,
          }}
          onContextMenu={event => event.stopPropagation()}
        >
          <TaskNotes
            key={propsTaskData.id}
            label="事项说明"
            value={propsTaskData.reflection}
            loading={propsTaskData.reflectionComplete === false}
            onSave={async reflection => {
              const updated = await patchTask(taskFor(propsTaskData.id) ?? propsTaskData, { reflection: reflection || null });
              if (updated) cacheTasks([updated]);
              setTaskRev(value => value + 1);
            }}
            onError={error => notify(error.message)}
          />
        </div>
      )}
      <Modal open={!!referenceGroup} onOpenChange={open => { if (!open) setReferenceGroup(null); }} title="引用已有事项" className="search-modal reference-picker">
        <input aria-label="搜索已有事项" placeholder="搜索事项" value={referenceSearch} onChange={event => setReferenceSearch(event.target.value)} />
        <div className="search-results">
          {referenceOptions.data?.map(task => (
            <button type="button" key={task.id} onClick={() => { const groupId = referenceGroup; setReferenceGroup(null); if (groupId) void run(() => referenceInto(groupId, task.id)); }}>
              <span>{task.title}</span>
            </button>
          ))}
          {!referenceOptions.data?.length && <p className="picker-empty">{referenceOptions.isLoading ? '正在加载…' : '没有匹配的事项'}</p>}
        </div>
      </Modal>
    </>
  );
}
