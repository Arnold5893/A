import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import { formatInTimeZone } from 'date-fns-tz';
import { Plus, RefreshCw, Moon, Clock, X, ChevronLeft, ChevronRight } from 'lucide-react';
import type { TaskDTO, TimeSlotDTO, TimeSlotTaskType, TodayDTO, WeekSlotsDTO } from '../../../../../../packages/contracts/index.js';
import { shiftDay } from '../../../../../../packages/date/index.js';
import { allTasks, api, queryClient, useApp } from '../../lib/api';
import { LoadState } from '../../components/ui';
import './track.css';

const BANDS = [
  { key: 'dawn', label: '凌晨', from: 0, to: 6 },
  { key: 'morning', label: '上午', from: 6, to: 12 },
  { key: 'afternoon', label: '下午', from: 12, to: 18 },
  { key: 'evening', label: '晚上', from: 18, to: 24 }
] as const;
const WHEEL_ITEM_WIDTH = 220;
const WHEEL_GAP = 10;
/** 一个时间块里最多平铺的事项，超出部分用「还有 N 项」提示（悬浮卡里有完整列表）。 */
const SLOT_TASK_LIMIT = 4;

type Category = 'work' | 'health' | 'study' | 'neg';
type DragKind = 'task' | 'habit';
type WheelItem = { key: string; kind: 'task' | 'empty'; taskId?: string; title: string };
type CatchupItem = { date: string; hour: number; key: string };

const pad = (hour: number) => String(hour).padStart(2, '0');

function readLastSeen() {
  try { return localStorage.getItem('a.track.lastSeen'); } catch { return null; }
}

function writeLastSeen() {
  try { localStorage.setItem('a.track.lastSeen', new Date().toISOString()); } catch (error) { console.error(error); }
}

function categoryOf(title: string): Category {
  if (/游戏|熬夜|刷剧|短视频|抖音|微博|追剧|闲逛|零食|发呆/.test(title)) return 'neg';
  if (/健身|运动|跑步|散步|瑜伽|骑车|游泳|球|拉伸|爬山|徒步/.test(title)) return 'health';
  if (/阅读|读书|学习|课程|复习|背单词|练习|网课|考试|写作/.test(title)) return 'study';
  return 'work';
}

function categoryOfSlot(slot: TimeSlotDTO): Category {
  if (!slot.tasks.length) return 'work';
  const categories = slot.tasks.map(task => categoryOf(task.title));
  if (categories.includes('neg')) return 'neg';
  if (categories.includes('health')) return 'health';
  if (categories.includes('study')) return 'study';
  return 'work';
}

export function Track() {
  const { bootstrap, notify } = useApp();
  const zone = bootstrap.user.timezone;
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60 * 1000);
    return () => window.clearInterval(timer);
  }, []);
  const [lastSeen, setLastSeen] = useState<string | null>(() => readLastSeen());
  const [dayOffset, setDayOffset] = useState(0);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      const prevDay = event.key === '[' || ((event.ctrlKey || event.metaKey) && event.key === 'ArrowLeft');
      const nextDay = event.key === ']' || ((event.ctrlKey || event.metaKey) && event.key === 'ArrowRight');
      if (!prevDay && !nextDay) return;
      event.preventDefault();
      event.stopPropagation();
      setDayOffset(value => (prevDay ? value + 1 : Math.max(0, value - 1)));
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
  const today = formatInTimeZone(now, zone, 'yyyy-MM-dd');
  const date = dayOffset === 0 ? today : shiftDay(today, -dayOffset);
  const isToday = dayOffset === 0;
  const currentHour = Number(formatInTimeZone(now, zone, 'H'));

  const slotsQuery = useQuery({ queryKey: ['track', date], queryFn: () => api<TimeSlotDTO[]>('listTimeSlots', { date }) });
  const tasksQuery = useQuery({ queryKey: ['track-tasks', date], queryFn: () => allTasks('calendar', { start: date, end: date }) });
  const tasks = tasksQuery.data ?? [];
  const enabledHabits = useMemo(() => bootstrap.habits.filter(habit => {
    if (!habit.enabled) return false;
    if (habit.activeFrom && habit.activeFrom > date) return false;
    if (habit.activeUntil && habit.activeUntil < date) return false;
    if (habit.daysOfWeek?.length && !habit.daysOfWeek.includes(new Date(`${date}T12:00:00Z`).getUTCDay())) return false;
    return true;
  }), [bootstrap.habits, date]);

  const slotMap = useMemo(() => new Map((slotsQuery.data ?? []).map(slot => [slot.hour, slot])), [slotsQuery.data]);

  const lastSeenDate = lastSeen ? new Date(lastSeen) : null;
  const validLastSeen = lastSeenDate && !Number.isNaN(lastSeenDate.getTime()) ? lastSeenDate : null;
  const cappedStart = validLastSeen
    ? new Date(Math.max(validLastSeen.getTime(), now.getTime() - 24 * 60 * 60 * 1000))
    : null;
  const startDate = cappedStart ? formatInTimeZone(cappedStart, zone, 'yyyy-MM-dd') : date;
  const startHour = cappedStart ? Number(formatInTimeZone(cappedStart, zone, 'H')) : 0;
  const dayDiff = Math.max(0, Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`)) / 86400000));
  const awayHours = Math.max(1, dayDiff * 24 + currentHour - startHour);
  const candidates = useMemo(() => {
    const result: CatchupItem[] = [];
    if (!isToday || startDate > date) return result;
    for (let day = startDate; day <= date; day = shiftDay(day, 1)) {
      const from = day === startDate ? startHour : 0;
      const to = day === date ? currentHour : 24;
      for (let hour = from; hour < to; hour++) result.push({ date: day, hour, key: `${day}:${hour}` });
    }
    return result;
  }, [isToday, startDate, startHour, date, currentHour]);
  const catchupQuery = useQuery({
    queryKey: ['track-catchup', startDate, date],
    queryFn: () => api<WeekSlotsDTO>('listWeekSlots', { start: startDate, end: date }),
    enabled: candidates.length > 0
  });
  const validSlotKeys = useMemo(() => new Set(
    (catchupQuery.data?.slots ?? [])
      .filter(slot => slot.kind !== 'normal' || slot.tasks.length > 0 || slot.note.trim() !== '')
      .map(slot => `${slot.date}:${slot.hour}`)
  ), [catchupQuery.data]);

  const [dragOver, setDragOver] = useState<number | null>(null);
  const [draggingChip, setDraggingChip] = useState<string | null>(null);
  const [draggingKind, setDraggingKind] = useState<DragKind | null>(null);
  const [pulseHour, setPulseHour] = useState<number | null>(null);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [adhocTitle, setAdhocTitle] = useState('');
  const [adhocOpen, setAdhocOpen] = useState(false);
  const [catchupDone, setCatchupDone] = useState(false);
  const [catchupItems, setCatchupItems] = useState<CatchupItem[] | null>(null);
  const [catchupResults, setCatchupResults] = useState<Map<string, 'sleep' | 'untracked'>>(new Map());
  const [openCatchupKey, setOpenCatchupKey] = useState<string | null>(null);
  const [catchupBusy, setCatchupBusy] = useState(false);
  const [focusCatchupKey, setFocusCatchupKey] = useState<string | null>(null);
  const [openPastHour, setOpenPastHour] = useState<number | null>(null);
  useEffect(() => {
    if (openPastHour === null) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      if (target.closest('.track-past-split')) return;
      const cell = target.closest('[data-hour]');
      if (cell && Number(cell.getAttribute('data-hour')) === openPastHour) return;
      setOpenPastHour(null);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpenPastHour(null); };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKey);
    };
  }, [openPastHour]);
  const [detailCard, setDetailCard] = useState<{ slot: TimeSlotDTO; left: number; top: number } | null>(null);
  const [noteEditorHour, setNoteEditorHour] = useState<number | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const habitTaskIds = useRef(new Map<string, string>());
  const previousToday = useRef(today);
  const wheelRef = useRef<HTMLDivElement>(null);
  const pulseTimer = useRef<number | null>(null);
  const hoverTimer = useRef<number | null>(null);
  const detailRef = useRef<HTMLDivElement>(null);
  const noteClosedRef = useRef(false);

  const wheelTasks = tasks.filter(task => !task.habitId);
  const wheelItems: WheelItem[] = wheelTasks.length
    ? wheelTasks.map(task => ({ key: `task:${task.id}`, kind: 'task' as const, taskId: task.id, title: task.title }))
    : [{ key: 'empty', kind: 'empty' as const, title: '' }];
  const wheelCount = wheelItems.length;
  const activeIndex = wheelCount ? Math.min(Math.max(selectedIndex, 0), wheelCount - 1) : 0;
  const wheelOffset = -WHEEL_ITEM_WIDTH / 2 - activeIndex * (WHEEL_ITEM_WIDTH + WHEEL_GAP);

  useEffect(() => {
    const element = wheelRef.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      if (!wheelCount) return;
      setSelectedIndex(current => {
        const active = Math.min(Math.max(current, 0), wheelCount - 1);
        const delta = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
        return delta > 0 ? Math.min(active + 1, wheelCount - 1) : Math.max(active - 1, 0);
      });
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, [wheelCount]);

  useEffect(() => () => {
    if (pulseTimer.current !== null) window.clearTimeout(pulseTimer.current);
  }, []);

  useEffect(() => {
    const close = () => {
      if (hoverTimer.current !== null) { window.clearTimeout(hoverTimer.current); hoverTimer.current = null; }
      setDetailCard(null);
    };
    window.addEventListener('scroll', close, true);
    return () => {
      window.removeEventListener('scroll', close, true);
      if (hoverTimer.current !== null) window.clearTimeout(hoverTimer.current);
    };
  }, []);

  useLayoutEffect(() => {
    if (!detailCard || !detailRef.current) return;
    const rect = detailRef.current.getBoundingClientRect();
    let { left, top } = detailCard;
    if (rect.right > window.innerWidth - 8) left = Math.max(8, window.innerWidth - rect.width - 8);
    if (rect.bottom > window.innerHeight - 8) top = Math.max(8, window.innerHeight - rect.height - 8);
    if (Math.abs(left - detailCard.left) > 1 || Math.abs(top - detailCard.top) > 1) {
      setDetailCard({ ...detailCard, left, top });
    }
  }, [detailCard]);

  useEffect(() => {
    const save = () => writeLastSeen();
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') save();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      save();
    };
  }, []);

  // 桌面端长时间停在轨迹页跨过 0 点：重置补记状态，按新一天重新计算离开时长。
  useEffect(() => {
    if (previousToday.current === today) return;
    previousToday.current = today;
    setLastSeen(readLastSeen());
    setDayOffset(0);
    setCatchupItems(null);
    setCatchupDone(false);
    setCatchupResults(new Map());
    setOpenCatchupKey(null);
    setFocusCatchupKey(null);
    setOpenPastHour(null);
    setDetailCard(null);
    setNoteEditorHour(null);
    setNoteDraft('');
  }, [today]);

  useEffect(() => {
    if (catchupItems !== null || !catchupQuery.isSuccess) return;
    setCatchupItems(candidates.filter(item => !validSlotKeys.has(item.key)));
  }, [catchupItems, catchupQuery.isSuccess, candidates, validSlotKeys]);

  useEffect(() => {
    if (!focusCatchupKey) return;
    const element = document.getElementById(`catchup-${focusCatchupKey.replace(':', '-')}`);
    element?.focus();
    setFocusCatchupKey(null);
  }, [focusCatchupKey]);

  useEffect(() => {
    if (catchupDone || !catchupItems || catchupItems.length === 0) return;
    if (catchupResults.size < catchupItems.length) return;
    writeLastSeen();
    setCatchupDone(true);
    void slotsQuery.refetch();
    void queryClient.invalidateQueries({ queryKey: ['track-week'] });
  }, [catchupDone, catchupItems, catchupResults, slotsQuery, queryClient]);

  const ensureHabitTask = async (habitId: string, title: string) => {
    const cacheKey = `${date}:${habitId}`;
    const cached = habitTaskIds.current.get(cacheKey);
    if (cached) return cached;
    // 只复用真正属于该习惯的当天事项，不能按标题匹配（同名普通待办不是习惯打卡）。
    let existing = tasksQuery.data?.find(task => task.habitId === habitId);
    if (!existing) {
      const day = await api<TodayDTO>('resolveToday', { date });
      if (day.documentId) {
        await api('ensureHabits', { id: day.documentId });
        const result = await tasksQuery.refetch();
        const list = result.data ?? (await allTasks('calendar', { start: date, end: date }));
        existing = list.find(task => task.habitId === habitId);
      }
    }
    if (!existing) throw new Error(`当天还没有生成这个习惯事项：${title}`);
    habitTaskIds.current.set(cacheKey, existing.id);
    return existing.id;
  };

  const refreshSlots = async () => {
    await slotsQuery.refetch();
    void queryClient.invalidateQueries({ queryKey: ['track-week'] });
  };

  const commitSlot = async (hour: number, input: { kind: 'normal' | 'sleep' | 'untracked' | 'plan'; note?: string; planTaskId?: string; tasks?: { taskId: string; type: TimeSlotTaskType }[] }) => {
    try {
      await api('upsertTimeSlot', { date, hour, ...input });
      setPulseHour(hour);
      if (pulseTimer.current !== null) window.clearTimeout(pulseTimer.current);
      pulseTimer.current = window.setTimeout(() => setPulseHour(null), 240);
      await refreshSlots();
    } catch (error) {
      console.error(error);
    }
  };

  const writeNormal = (hour: number, slotTasks: { taskId: string; type: TimeSlotTaskType }[]) =>
    commitSlot(hour, { kind: 'normal', note: slotMap.get(hour)?.note ?? '', tasks: slotTasks });

  const removeSlotTask = (hour: number, taskId: string) => {
    const slot = slotMap.get(hour);
    if (!slot) return Promise.resolve();
    const tasks = slot.tasks.filter(item => item.taskId !== taskId).map(item => ({ taskId: item.taskId, type: item.type }));
    return commitSlot(hour, { kind: 'normal', note: slot.note, tasks });
  };

  const writePlan = (hour: number, planTaskId: string) => commitSlot(hour, { kind: 'plan', planTaskId });

  const removePlan = async (hour: number) => {
    if (!isToday || hour <= currentHour) return;
    const slot = slotMap.get(hour);
    if (!slot || slot.kind !== 'plan') return;
    try {
      await api('deleteTimeSlot', { id: slot.id });
      await refreshSlots();
    } catch (error) {
      console.error(error);
    }
  };

  const openNoteEditor = (hour: number) => {
    const slot = slotMap.get(hour);
    noteClosedRef.current = false;
    if (hoverTimer.current !== null) { window.clearTimeout(hoverTimer.current); hoverTimer.current = null; }
    setDetailCard(null);
    setNoteDraft(slot?.note ?? '');
    setNoteEditorHour(hour);
  };

  const closeNoteEditor = () => {
    if (noteClosedRef.current) return;
    noteClosedRef.current = true;
    setNoteEditorHour(null);
    setNoteDraft('');
  };

  const saveNoteEditor = async () => {
    if (noteClosedRef.current || noteEditorHour === null) return;
    const hour = noteEditorHour;
    const slot = slotMap.get(hour);
    if (noteDraft === (slot?.note ?? '')) {
      closeNoteEditor();
      return;
    }
    const kind = slot?.kind ?? 'normal';
    const slotTasks = slot?.tasks.map(task => ({ taskId: task.taskId, type: task.type })) ?? [];
    const planTaskId = slot?.planTaskId ?? undefined;
    const note = noteDraft;
    closeNoteEditor();
    try {
      await api('upsertTimeSlot', { date, hour, kind, note, planTaskId, tasks: slotTasks });
      await refreshSlots();
    } catch (error) {
      console.error(error);
    }
  };

  const dropOnHour = async (hour: number, event: React.DragEvent) => {
    event.preventDefault();
    setDragOver(null);
    const raw = event.dataTransfer.getData('application/a-track-task');
    if (!raw) return;
    let payload: { taskId?: string; habitId?: string; title?: string };
    try { payload = JSON.parse(raw) as { taskId?: string; habitId?: string; title?: string }; } catch { return; }

    if (hour > currentHour) {
      let taskId = payload.taskId;
      if (!taskId && payload.habitId) {
        try { taskId = await ensureHabitTask(payload.habitId, payload.title ?? ''); } catch (error) { console.error(error); notify((error as Error).message); return; }
      }
      if (taskId) await writePlan(hour, taskId);
      return;
    }

    if (hour !== currentHour) return;

    let taskId = payload.taskId;
    if (!taskId && payload.habitId) {
      try { taskId = await ensureHabitTask(payload.habitId, payload.title ?? ''); } catch (error) { console.error(error); notify((error as Error).message); return; }
    }
    if (!taskId) return;
    const next = new Map((slotMap.get(hour)?.tasks ?? []).map(task => [task.taskId, task.type]));
    next.set(taskId, 'work');
    await writeNormal(hour, [...next].map(([id, type]) => ({ taskId: id, type })));
  };

  const createAdhoc = async () => {
    const title = adhocTitle.trim();
    if (!title) {
      setAdhocOpen(false);
      return;
    }
    try {
      await api<TaskDTO>('createTask', { title, recordDate: date, directCalendar: true });
      setAdhocTitle('');
      setAdhocOpen(false);
      await tasksQuery.refetch();
    } catch (error) {
      console.error(error);
    }
  };

  const chooseCatchup = async (item: CatchupItem, kind: 'sleep' | 'untracked') => {
    if (catchupBusy || catchupResults.has(item.key)) return;
    setCatchupBusy(true);
    try {
      await api('upsertTimeSlot', { date: item.date, hour: item.hour, kind });
      const next = new Map(catchupResults);
      next.set(item.key, kind);
      setCatchupResults(next);
      setOpenCatchupKey(null);
      const nextItem = catchupItems?.find(candidate => candidate.key !== item.key && !next.has(candidate.key));
      if (nextItem) setFocusCatchupKey(nextItem.key);
      void slotsQuery.refetch();
    } catch (error) {
      console.error(error);
    } finally {
      setCatchupBusy(false);
    }
  };

  const catchupLoading = !catchupDone && candidates.length > 0 && catchupItems === null;
  const catchupActive = !catchupDone && catchupItems !== null && catchupItems.length > 0;
  const catchupVisible = isToday && (catchupLoading || catchupActive);

  const renderCell = (hour: number) => {
    const slot = slotMap.get(hour);
    const past = !isToday || hour < currentHour;
    const future = isToday && hour > currentHour;
    const isNow = isToday && hour === currentHour;
    const hasDone = !!slot?.tasks.some(task => task.type === 'done');
    const emptyNormal = slot?.kind === 'normal' && slot.tasks.length === 0 && slot.note.trim() === '';
    const unrecordedPast = past && (!slot || emptyNormal);
    const markedPast = past && (slot?.kind === 'sleep' || slot?.kind === 'untracked') ? slot.kind : null;
    const pastToggleable = unrecordedPast || markedPast !== null;
    const canAccept = isToday && (hour === currentHour || (hour > currentHour && (draggingKind === 'task' || draggingKind === 'habit')));
    const hasContent = !!slot && (slot.kind !== 'normal' || slot.tasks.length > 0 || slot.note.trim() !== '');
    const noteEditing = noteEditorHour === hour;
    const classes = ['track-cell'];
    if (future) classes.push('future');
    if (isNow) classes.push('now');
    if (unrecordedPast) classes.push('blank');
    else if (slot) {
      if (slot.kind === 'sleep') classes.push('sleep');
      else if (slot.kind === 'untracked') classes.push('untracked');
      else if (slot.kind === 'plan') { classes.push('plan'); if (!future) classes.push('ghost'); }
      else {
        if (hasDone) classes.push('done');
        else {
          const category = categoryOfSlot(slot);
          if (category === 'neg') classes.push('neg');
          else if (category === 'health') classes.push('health');
          else if (category === 'study') classes.push('study');
        }
      }
      if (past) classes.push('past-recorded');
      if (slot.kind === 'plan' && past) classes.push('breach');
    }
    if (pastToggleable) classes.push('clickable');
    if (dragOver === hour) classes.push(canAccept ? 'drag-over' : 'drag-forbidden');
    if (pulseHour === hour) classes.push('pulse');

    const openPast = pastToggleable && openPastHour === hour;
    return (
      <div
        key={hour}
        data-hour={hour}
        role={pastToggleable ? 'button' : undefined}
        tabIndex={pastToggleable ? 0 : -1}
        aria-label={`${pad(hour)}:00`}
        className={classes.join(' ')}
        onClick={pastToggleable ? () => {
          if (hoverTimer.current !== null) { window.clearTimeout(hoverTimer.current); hoverTimer.current = null; }
          setDetailCard(null);
          setOpenPastHour(openPast ? null : hour);
        } : undefined}
        onKeyDown={event => {
          if (pastToggleable && (event.key === 'Enter' || event.key === ' ')) {
            event.preventDefault();
            if (hoverTimer.current !== null) { window.clearTimeout(hoverTimer.current); hoverTimer.current = null; }
            setDetailCard(null);
            setOpenPastHour(hour);
          }
        }}
        onDragOver={event => {
          setDragOver(hour);
          if (canAccept) {
            event.preventDefault();
            event.dataTransfer.dropEffect = 'copy';
          } else {
            event.dataTransfer.dropEffect = 'none';
          }
        }}
        onDragLeave={() => setDragOver(current => current === hour ? null : current)}
        onDrop={event => void dropOnHour(hour, event)}
        onMouseEnter={event => {
          if (!slot || !hasContent || noteEditing) return;
          if (hoverTimer.current !== null) window.clearTimeout(hoverTimer.current);
          const rect = event.currentTarget.getBoundingClientRect();
          const slotForCard = slot;
          hoverTimer.current = window.setTimeout(() => {
            hoverTimer.current = null;
            const width = 280;
            let left = rect.right + 8;
            if (left + width > window.innerWidth - 8) left = rect.left - width - 8;
            if (left < 8) left = 8;
            let top = rect.top;
            if (top + 228 > window.innerHeight - 8) top = Math.max(8, window.innerHeight - 228);
            setDetailCard({ slot: slotForCard, left, top });
          }, 1200);
        }}
        onMouseLeave={() => {
          if (hoverTimer.current !== null) { window.clearTimeout(hoverTimer.current); hoverTimer.current = null; }
          setDetailCard(null);
        }}
        onDoubleClick={isNow ? () => {
          if (noteEditing) return;
          if (hoverTimer.current !== null) { window.clearTimeout(hoverTimer.current); hoverTimer.current = null; }
          setDetailCard(null);
          openNoteEditor(hour);
        } : undefined}
      >
        <div className="track-cell-head"><span>{pad(hour)}</span></div>
        <div className={`track-cell-body ${slot?.kind === 'normal' && !emptyNormal ? 'task-body' : ''} ${slot?.kind === 'sleep' || slot?.kind === 'untracked' || !slot || emptyNormal ? 'center-body' : ''}`}>
          {noteEditing ? (
            <div className="track-note-editor">
              <textarea
                autoFocus
                value={noteDraft}
                onChange={event => setNoteDraft(event.target.value)}
                onKeyDown={event => {
                  if (event.nativeEvent.isComposing) return;
                  if (event.key === 'Enter' && !event.shiftKey) {
                    event.preventDefault();
                    void saveNoteEditor();
                  }
                  if (event.key === 'Escape') {
                    event.preventDefault();
                    closeNoteEditor();
                  }
                }}
                onBlur={() => void saveNoteEditor()}
                onDoubleClick={event => event.stopPropagation()}
              />
            </div>
          ) : future && slot?.kind !== 'plan' ? null : openPast ? (
            <div className="track-past-split">
              <button
                className={`track-catchup-choice sleep ${markedPast === 'sleep' ? 'selected' : ''}`}
                onClick={event => {
                  event.stopPropagation();
                  if (markedPast === 'sleep') { setOpenPastHour(null); return; }
                  void commitSlot(hour, { kind: 'sleep' }).then(() => setOpenPastHour(null));
                }}
              ><Moon className="track-catchup-icon sleep" aria-hidden="true" /></button>
              <button
                className={`track-catchup-choice untracked ${markedPast === 'untracked' ? 'selected' : ''}`}
                onClick={event => {
                  event.stopPropagation();
                  if (markedPast === 'untracked') { setOpenPastHour(null); return; }
                  void commitSlot(hour, { kind: 'untracked' }).then(() => setOpenPastHour(null));
                }}
              ><Clock className="track-catchup-icon untracked" aria-hidden="true" /></button>
            </div>
          ) : unrecordedPast ? (
            <div className="track-question" aria-hidden="true">?</div>
          ) : <>
            {slot?.kind === 'sleep' && <Moon className="track-status-icon sleep" aria-hidden="true" />}
            {slot?.kind === 'untracked' && <Clock className="track-status-icon untracked" aria-hidden="true" />}
            {slot?.kind === 'plan' && <div className="track-reveal track-plan-name">{slot.planTaskTitle ?? ''}</div>}
            {future && slot?.kind === 'plan' && (
              <button type="button" className="track-plan-remove" aria-label="删除计划" onClick={event => { event.stopPropagation(); void removePlan(hour); }}><X size={11} /></button>
            )}
            {slot?.kind === 'normal' && <div className="track-reveal">
              {!!slot.tasks.length && <div className="track-task-list" onWheel={event => event.stopPropagation()}>
                {slot.tasks.slice(0, SLOT_TASK_LIMIT).map(task => (
                  <div className={`track-task-row ${task.type === 'done' ? 'done' : ''}`} key={task.taskId}>
                    <i className={`track-task-bar ${task.type === 'done' ? 'done' : categoryOf(task.title)}`} />
                    <span className="track-task-name">{task.title}{task.type === 'done' && <span className="track-task-check">✓</span>}</span>
                    {isNow && <button type="button" className="track-task-remove" aria-label={`移除 ${task.title}`} onClick={event => { event.stopPropagation(); void removeSlotTask(hour, task.taskId); }}><X size={11} /></button>}
                  </div>
                ))}
                {slot.tasks.length > SLOT_TASK_LIMIT && <div className="track-task-more">还有 {slot.tasks.length - SLOT_TASK_LIMIT} 项</div>}
              </div>}
              {slot.note && <div className="track-note">{slot.note}</div>}
            </div>}
          </>}
        </div>
      </div>
    );
  };

  return (
    <div className="track-view">
      {catchupVisible ? (
        catchupLoading ? (
          catchupQuery.error
            ? <div className="track-load"><button className="button" onClick={() => void catchupQuery.refetch()} aria-label="重试"><RefreshCw size={16} /></button></div>
            : <LoadState />
        ) : (
          <CatchupView
            items={catchupItems!}
            results={catchupResults}
            awayHours={awayHours}
            openKey={openCatchupKey}
            onOpen={setOpenCatchupKey}
            onChoose={chooseCatchup}
            busy={catchupBusy}
          />
        )
      ) : (
        <>
          <div className="track-top-area">
            <div className="track-wheel" ref={wheelRef}>
              <div className="track-wheel-track" style={{ transform: `translateX(${wheelOffset}px)` }}>
                {wheelItems.map((item, index) => {
                  const active = index === activeIndex;
                  const empty = item.kind === 'empty';
                  const draggable = active && !empty;
                  return (
                    <div
                      className={`track-wheel-item ${empty ? 'empty' : ''} ${active ? 'active' : ''} ${draggingChip === item.key ? 'dragging' : ''}`}
                      key={item.key}
                      draggable={draggable}
                      onClick={() => setSelectedIndex(index)}
                      onDragStart={draggable ? event => {
                        setDraggingChip(item.key);
                        setDraggingKind('task');
                        event.dataTransfer.setData('application/a-track-task', JSON.stringify({ taskId: item.taskId }));
                        event.dataTransfer.effectAllowed = 'copy';
                      } : undefined}
                      onDragEnd={() => { setDraggingChip(null); setDraggingKind(null); setDragOver(null); }}
                    >
                      {item.kind === 'task' ? <span className="track-wheel-title">{item.title}</span> : null}
                    </div>
                  );
                })}
              </div>
            </div>
            {adhocOpen ? (
              <form
                className="track-adhoc-card"
                onSubmit={event => { event.preventDefault(); void createAdhoc(); }}
                onBlur={event => {
                  const next = event.relatedTarget as Node | null;
                  if (!event.currentTarget.contains(next) && !adhocTitle.trim()) setAdhocOpen(false);
                }}
              >
                <input
                  autoFocus
                  autoComplete="off"
                  placeholder="突发的事"
                  value={adhocTitle}
                  onChange={event => setAdhocTitle(event.target.value)}
                  onKeyDown={event => {
                    if (event.key === 'Escape') { setAdhocTitle(''); setAdhocOpen(false); }
                  }}
                />
                <button type="submit" className="track-adhoc-submit">添加</button>
              </form>
            ) : (
              <button type="button" className="track-adhoc-add" aria-label="新建突发的事" onClick={() => setAdhocOpen(true)}><Plus size={16} /></button>
            )}
          </div>

          <div className="track-daybar">
            <button type="button" className="track-daynav" aria-label="前一天" onClick={() => setDayOffset(value => value + 1)}><ChevronLeft size={15} /></button>
            <button type="button" className="track-daylabel" title="回到今天" onClick={() => setDayOffset(0)}>{dayOffset === 0 ? '今天' : date.slice(5)}</button>
            <button type="button" className="track-daynav" aria-label="后一天" disabled={dayOffset === 0} onClick={() => setDayOffset(value => Math.max(0, value - 1))}><ChevronRight size={15} /></button>
          </div>

          <div className="track-main-row">
            <div className="track-today">
              <div className="track-bands">
                {slotsQuery.error ? <div className="track-load"><button className="button" onClick={() => void slotsQuery.refetch()} aria-label="重试" title={slotsQuery.error.message}><RefreshCw size={16} /></button></div> : BANDS.map(band => (
                  <section className="track-band" key={band.key}>
                    <div className="track-band-head"><b>{band.label}</b><span>{pad(band.from)}–{pad(band.to)}</span></div>
                    <div className="track-band-hours">
                      {Array.from({ length: band.to - band.from }, (_, index) => renderCell(band.from + index))}
                    </div>
                  </section>
                ))}
              </div>
            </div>

            {enabledHabits.length > 0 && <aside className="track-habits">
              <div className="track-habit-list">
                {enabledHabits.map(habit => (
                  <div
                    className={`track-habit-card ${draggingChip === habit.id ? 'dragging' : ''}`}
                    key={habit.id}
                    draggable
                    onDragStart={event => { setDraggingChip(habit.id); setDraggingKind('habit'); event.dataTransfer.setData('application/a-track-task', JSON.stringify({ habitId: habit.id, title: habit.title })); event.dataTransfer.effectAllowed = 'copy'; }}
                    onDragEnd={() => { setDraggingChip(null); setDraggingKind(null); setDragOver(null); }}
                  >
                    <span className="track-habit-name">{habit.title}</span>
                  </div>
                ))}
              </div>
            </aside>}
          </div>
        </>
      )}
      {detailCard && createPortal(
        <div ref={detailRef} className="track-detail-card" style={{ left: detailCard.left, top: detailCard.top }}>
          <div className="track-detail-time">{pad(detailCard.slot.hour)}:00–{pad((detailCard.slot.hour + 1) % 24)}:00</div>
          {detailCard.slot.kind === 'normal' && detailCard.slot.tasks.map(task => (
            <div className={`track-detail-task ${task.type === 'done' ? 'done' : ''}`} key={task.taskId}>
              <i className={`track-detail-bar ${task.type === 'done' ? 'done' : categoryOf(task.title)}`} />
              <span>{task.title}</span>
            </div>
          ))}
          {detailCard.slot.kind === 'plan' && <div className="track-detail-state"><Clock className="track-detail-icon plan" aria-hidden="true" /><span>{detailCard.slot.planTaskTitle ?? ''}</span></div>}
          {detailCard.slot.kind === 'sleep' && <Moon className="track-detail-icon sleep" aria-hidden="true" />}
          {detailCard.slot.kind === 'untracked' && <Clock className="track-detail-icon untracked" aria-hidden="true" />}
          {detailCard.slot.note && <div className="track-detail-note">{detailCard.slot.note}</div>}
        </div>,
        document.body
      )}
    </div>
  );
}

function CatchupView({ items, results, awayHours, openKey, onOpen, onChoose, busy }: {
  items: CatchupItem[];
  results: Map<string, 'sleep' | 'untracked'>;
  awayHours: number;
  openKey: string | null;
  onOpen: (key: string) => void;
  onChoose: (item: CatchupItem, kind: 'sleep' | 'untracked') => void;
  busy: boolean;
}) {
  const groups = new Map<string, CatchupItem[]>();
  for (const item of items) {
    const group = groups.get(item.date) ?? [];
    group.push(item);
    groups.set(item.date, group);
  }
  const activeKey = items.find(item => !results.has(item.key))?.key ?? null;
  return (
    <div className="track-catchup">
      <div className="track-catchup-head">
        <span>离开 {awayHours} 小时</span>
        <div className="track-catchup-dots">
          {items.map(item => <i key={item.key} className={results.has(item.key) ? 'done' : ''} />)}
        </div>
      </div>
      <div className="track-catchup-list">
        {[...groups].map(([date, group], index) => (
          <div className="track-catchup-day" key={date}>
            {index > 0 && <div className="track-catchup-divider" />}
            <div className="track-catchup-grid">
              {group.map(item => {
                const result = results.get(item.key);
                const open = openKey === item.key;
                const canOpen = item.key === activeKey;
                return (
                  <div
                    id={`catchup-${item.key.replace(':', '-')}`}
                    key={item.key}
                    tabIndex={0}
                    className={`track-catchup-block ${result ? 'done' : ''} ${open ? 'open' : ''} ${canOpen ? 'active' : 'locked'}`}
                    onClick={() => { if (canOpen && !result && !open) onOpen(item.key); }}
                  >
                    {result
                      ? (result === 'sleep' ? <Moon className="track-catchup-icon sleep" aria-hidden="true" /> : <Clock className="track-catchup-icon untracked" aria-hidden="true" />)
                      : open ? (
                        <div className="track-catchup-split" onClick={event => event.stopPropagation()}>
                          <button className="track-catchup-choice sleep" disabled={busy} onClick={() => onChoose(item, 'sleep')}><Moon className="track-catchup-icon sleep" aria-hidden="true" /></button>
                          <button className="track-catchup-choice untracked" disabled={busy} onClick={() => onChoose(item, 'untracked')}><Clock className="track-catchup-icon untracked" aria-hidden="true" /></button>
                        </div>
                      ) : <span className="track-catchup-question" aria-hidden="true">?</span>}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
