import { db } from '../db/index.js';
import { scopeWhere, taskInclude } from './scope.js';
export async function analytics(ownerId: string, scope: 'records' | 'connected', start: string, end: string) {
  const where = await scopeWhere(db, ownerId, scope);
  const tasks = await db.task.findMany({ where: { AND: [where, { recordDate: { gte: start, lte: end } }] }, include: taskInclude });
  const unassigned = await db.task.count({ where: { AND: [where, { recordDate: null }] } });
  const days = new Map<string, { date: string; completed: number; seconds: number }>(); const tags = new Map<string, number>(); const habits = new Map<string, { id: string; title: string; total: number; completed: number }>();
  let actualSeconds = 0; let completed = 0; let unparsed = 0;
  const definitions = await db.habitDefinition.findMany({ where: { ownerId } });
  for (const t of tasks) {
    const seconds = t.entries.reduce((s,e) => s + (e.durationSeconds ?? 0), 0); actualSeconds += seconds; if (t.completed) completed++;
    unparsed += t.entries.filter(e => e.rawText && e.durationSeconds === null).length;
    const day = days.get(t.recordDate!) ?? { date: t.recordDate!, completed: 0, seconds: 0 }; day.seconds += seconds; if (t.completed) day.completed++; days.set(day.date, day);
    for (const { tag } of t.tags) tags.set(tag.name, (tags.get(tag.name) ?? 0) + seconds);
    if (t.habitId) { const habit = habits.get(t.habitId) ?? { id: t.habitId, title: definitions.find(h => h.id === t.habitId)?.title ?? t.title, total: 0, completed: 0 }; habit.total++; if (t.completed) habit.completed++; habits.set(habit.id, habit); }
  }
  return { total: tasks.length, completed, actualSeconds, unassigned, unparsed, days: [...days.values()].sort((a,b)=>a.date.localeCompare(b.date)), tags: [...tags].map(([name, seconds])=>({ name, seconds })), habits: [...habits.values()] };
}
