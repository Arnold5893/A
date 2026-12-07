import { useEffect, useMemo, useState } from 'react';
import { format, startOfWeek, endOfWeek, startOfMonth, endOfMonth, subDays, getISOWeek } from 'date-fns';
import { X } from 'lucide-react';
import { allTasks } from '../../lib/api';

type Reminder = { key: string; text: string };

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const storageKey = (date: string) => `a.track.reminders.${date}`;

function readDismissed(date: string): string[] {
  try {
    const raw = localStorage.getItem(storageKey(date));
    const value = raw ? JSON.parse(raw) : [];
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

function writeDismissed(date: string, keys: string[]) {
  try {
    localStorage.setItem(storageKey(date), JSON.stringify(keys));
  } catch {
    /* 忽略存储失败 */
  }
}

/** 今日提醒：未完成回顾 + 周/月计划节点提示。只在今天渲染。 */
export function TodayReminders({ date }: { date: string }) {
  const safeDate = DATE_RE.test(date) ? date : null;
  const [dismissed, setDismissed] = useState<string[]>(() => (safeDate ? readDismissed(safeDate) : []));
  const [counts, setCounts] = useState<{ day: number; week: number; month: number } | null>(null);

  useEffect(() => {
    setDismissed(safeDate ? readDismissed(safeDate) : []);
  }, [safeDate]);

  const calendar = useMemo(() => {
    if (!safeDate) return null;
    const base = new Date(`${safeDate}T12:00:00`);
    if (Number.isNaN(base.getTime())) return null;
    return {
      base,
      weekStart: format(startOfWeek(base, { weekStartsOn: 1 }), 'yyyy-MM-dd'),
      weekEnd: format(endOfWeek(base, { weekStartsOn: 1 }), 'yyyy-MM-dd'),
      monthStart: format(startOfMonth(base), 'yyyy-MM-dd'),
      monthEnd: format(endOfMonth(base), 'yyyy-MM-dd'),
      dayBefore: format(subDays(base, 1), 'yyyy-MM-dd'),
      weekday: base.getDay(),
      dayOfMonth: base.getDate(),
      lastOfMonth: format(base, 'yyyy-MM-dd') === format(endOfMonth(base), 'yyyy-MM-dd')
    };
  }, [safeDate]);

  useEffect(() => {
    if (!calendar) return;
    let active = true;
    const incomplete = async (start: string, end: string) => {
      const tasks = await allTasks('calendar', { start, end });
      return tasks.filter(task => !task.habitId && !task.completed && task.recordDate && task.recordDate >= start && task.recordDate <= end).length;
    };
    void Promise.all([
      incomplete(calendar.dayBefore, calendar.dayBefore),
      incomplete(calendar.weekStart, calendar.weekEnd),
      incomplete(calendar.monthStart, calendar.monthEnd)
    ])
      .then(([day, week, month]) => {
        if (active) setCounts({ day, week, month });
      })
      .catch(() => {
        /* 统计失败时不打断页面 */
      });
    return () => {
      active = false;
    };
  }, [calendar]);

  const reminders = useMemo(() => {
    const list: Reminder[] = [];
    if (!calendar) return list;
    if (counts) {
      if (counts.day > 0) list.push({ key: 'review-day', text: `你在过去一天中有 ${counts.day} 项代办没有完成` });
      if (calendar.weekday === 0 && counts.week > 0) list.push({ key: 'review-week', text: `你在过去一周中有 ${counts.week} 项代办没有完成` });
      if ((calendar.dayOfMonth === 15 || calendar.lastOfMonth) && counts.month > 0) list.push({ key: 'review-month', text: `你在过去一个月中有 ${counts.month} 项代办没有完成` });
    }
    if (calendar.weekday === 1) list.push({ key: 'plan-week', text: `第 ${getISOWeek(calendar.base)} 周开始，要写写周计划吗？` });
    if (calendar.weekday === 0) list.push({ key: 'summary-week', text: '本周结束，要写写周总结吗？' });
    if (calendar.dayOfMonth === 1) list.push({ key: 'plan-month', text: `进入 ${calendar.base.getMonth() + 1} 月了，要写写月计划吗？` });
    if (calendar.dayOfMonth === 15) list.push({ key: 'review-month-mid', text: '月中了，要复盘一下本月吗？' });
    if (calendar.lastOfMonth) list.push({ key: 'summary-month', text: '本月最后一天，要写写月总结吗？' });
    return list.filter(item => !dismissed.includes(item.key)).slice(0, 3);
  }, [counts, calendar, dismissed]);

  if (!calendar || !reminders.length) return null;

  return (
    <div className="today-reminders">
      {reminders.map(item => (
        <div className="today-reminder" key={item.key}>
          <span>{item.text}</span>
          <button
            type="button"
            className="today-reminder-close"
            aria-label="关闭提醒"
            onClick={() => {
              const next = [...dismissed, item.key];
              setDismissed(next);
              writeDismissed(safeDate ?? date, next);
            }}
          >
            <X size={13} />
          </button>
        </div>
      ))}
    </div>
  );
}
