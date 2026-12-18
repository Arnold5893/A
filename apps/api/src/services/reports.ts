import { transact, type Tx } from '../db/index.js';
import { createNodeIn } from './documents.js';
import { json, ownedNode } from './common.js';

type ReportNode = { type: string; attrs?: Record<string, unknown>; content?: ReportNode[]; text?: string };

const DAY = 86_400_000;
const at = (date: string) => new Date(`${date}T00:00:00Z`);
const iso = (date: Date) => date.toISOString().slice(0, 10);
const addDays = (date: string, days: number) => iso(new Date(at(date).getTime() + days * DAY));
const weekdayIndex = (date: string) => (at(date).getUTCDay() + 6) % 7;
const startOfWeek = (date: string) => addDays(date, -weekdayIndex(date));
const startOfMonth = (date: string) => `${date.slice(0, 7)}-01`;
const endOfMonth = (date: string) => iso(new Date(Date.UTC(at(date).getUTCFullYear(), at(date).getUTCMonth() + 1, 1) - DAY));
const isoWeek = (date: string) => {
  const target = at(date);
  target.setUTCDate(target.getUTCDate() - weekdayIndex(date) + 3);
  const firstThursday = new Date(Date.UTC(target.getUTCFullYear(), 0, 4));
  firstThursday.setUTCDate(firstThursday.getUTCDate() - ((firstThursday.getUTCDay() + 6) % 7) + 3);
  return 1 + Math.round((target.getTime() - firstThursday.getTime()) / (7 * DAY));
};
/** ISO 周所属年份（跨年周按周四所在年份，如 2024-12-30 属于 2025 年第 1 周）。 */
const isoWeekYear = (date: string) => {
  const target = at(date);
  target.setUTCDate(target.getUTCDate() - weekdayIndex(date) + 3);
  return target.getUTCFullYear();
};

const heading = (level: number, text = ''): ReportNode => ({ type: 'heading', attrs: { level }, content: text ? [{ type: 'text', text }] : [] });
const paragraph = (text = ''): ReportNode => ({ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] });
const taskList = (items: { title: string; checked: boolean }[]): ReportNode => ({ type: 'taskList', content: items.map(item => ({ type: 'taskItem', attrs: { checked: item.checked }, content: [{ type: 'paragraph', content: [{ type: 'text', text: item.title }] }] })) });
const bulletList = (items: string[]): ReportNode => ({ type: 'bulletList', content: items.map(text => ({ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })) });
const doc = (content: ReportNode[]): ReportNode => ({ type: 'doc', content });

const WEEKDAYS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
const dayLabel = (date: string) => `${WEEKDAYS[weekdayIndex(date)]}（${date.slice(5)}）`;
const monthLabel = (date: string) => `${date.slice(0, 4)}年${Number(date.slice(5, 7))}月`;

const textOf = (node: ReportNode): string => (node.type === 'text' ? (node.text ?? '') : (node.content ?? []).map(textOf).join(''));
const hasHeading = (node: ReportNode, text: string): boolean => (node.type === 'heading' && textOf(node) === text) || (node.content ?? []).some(child => hasHeading(child, text));

const weeklyTemplate = () => doc([heading(2, '本周总结'), paragraph(), heading(2, '下周计划'), paragraph()]);
const monthlyTemplate = () => doc([heading(2, '本月总结'), paragraph(), heading(2, '下月计划'), paragraph()]);

async function ensureFolder(tx: Tx, ownerId: string, title: string, parentId: string | null) {
  const existing = await tx.node.findFirst({ where: { ownerId, kind: 'folder', parentId, title, deletedAt: null } });
  if (existing) return existing.id;
  const node = await createNodeIn(tx, ownerId, { kind: 'folder', parentId, title });
  return node.id;
}

async function ensureReport(tx: Tx, ownerId: string, folderId: string, title: string, template: ReportNode) {
  const existing = await tx.node.findFirst({ where: { ownerId, parentId: folderId, title, deletedAt: null } });
  if (existing) return existing.id;
  const node = await createNodeIn(tx, ownerId, { kind: 'document', parentId: folderId, title });
  await tx.document.update({ where: { nodeId: node.id }, data: { content: json(template), reportPending: true } });
  return node.id;
}

async function appendSection(tx: Tx, documentId: string, sectionTitle: string, body: ReportNode[]) {
  const document = await tx.document.findUniqueOrThrow({ where: { nodeId: documentId }, select: { content: true } });
  const current = document.content as ReportNode;
  if (hasHeading(current, sectionTitle)) return;
  const next = doc([...(current.content ?? []), heading(2, sectionTitle), ...body]);
  await tx.document.update({ where: { nodeId: documentId }, data: { content: json(next), version: { increment: 1 } } });
}

type ReportData = {
  tasks: { title: string; recordDate: string | null; completed: boolean | null; habitId: string | null }[];
  habits: { id: string; title: string }[];
  occurrences: { habitId: string; recordDate: string; completed: boolean }[];
};

async function collect(tx: Tx, ownerId: string, start: string, end: string): Promise<ReportData> {
  const [tasks, habits, occurrences] = await Promise.all([
    tx.task.findMany({ where: { ownerId, deletedAt: null, recordDate: { gte: start, lte: end } }, select: { title: true, recordDate: true, completed: true, habitId: true } }),
    tx.habitDefinition.findMany({ where: { ownerId, deletedAt: null }, orderBy: [{ position: 'asc' }], select: { id: true, title: true } }),
    tx.habitOccurrence.findMany({ where: { ownerId, recordDate: { gte: start, lte: end } }, select: { habitId: true, recordDate: true, taskId: true, suppressed: true } })
  ]);
  const taskIds = occurrences.map(item => item.taskId).filter((id): id is string => !!id);
  const completedIds = new Set((await tx.task.findMany({ where: { ownerId, id: { in: taskIds }, completed: true }, select: { id: true } })).map(item => item.id));
  return {
    tasks,
    habits,
    occurrences: occurrences.map(item => ({ habitId: item.habitId, recordDate: item.recordDate, completed: !item.suppressed && !!item.taskId && completedIds.has(item.taskId) }))
  };
}

const hasData = (data: ReportData) => data.tasks.some(task => !task.habitId) || data.occurrences.some(item => item.completed);

function weekBody(data: ReportData, start: string, days: number) {
  const body: ReportNode[] = [];
  const todo = data.tasks.filter(task => !task.habitId);
  const done = todo.filter(task => task.completed).length;
  body.push(paragraph(`共 ${todo.length} 项，完成 ${done} 项。`));
  for (let index = 0; index < days; index++) {
    const date = addDays(start, index);
    const dayTasks = todo.filter(task => task.recordDate === date);
    if (!dayTasks.length) continue;
    body.push(heading(3, dayLabel(date)));
    const finished = dayTasks.filter(task => task.completed);
    const pending = dayTasks.filter(task => !task.completed);
    if (finished.length) {
      body.push(paragraph('完成：'));
      body.push(taskList(finished.map(task => ({ title: task.title, checked: true }))));
    }
    if (pending.length) {
      body.push(paragraph('未完成：'));
      body.push(taskList(pending.map(task => ({ title: task.title, checked: false }))));
    }
  }
  body.push(heading(3, '习惯'));
  if (!data.habits.length) body.push(paragraph('没有启用中的习惯。'));
  else {
    const span = Array.from({ length: days }, (_, index) => addDays(start, index));
    body.push(bulletList(data.habits.map(habit => {
      const missed = span.filter(date => !data.occurrences.some(item => item.habitId === habit.id && item.recordDate === date && item.completed));
      const summary = `${habit.title}：${days - missed.length} / ${days} 天`;
      if (!missed.length || missed.length === days) return summary;
      return `${summary}（缺 ${missed.map(date => WEEKDAYS[weekdayIndex(date)]).join('、')}）`;
    })));
  }
  return body;
}

function monthBody(data: ReportData, start: string, end: string) {
  const body: ReportNode[] = [];
  const todo = data.tasks.filter(task => !task.habitId);
  const done = todo.filter(task => task.completed).length;
  const rate = todo.length ? Math.round((done / todo.length) * 100) : 0;
  const days = Math.round((at(end).getTime() - at(start).getTime()) / DAY) + 1;
  const active = new Set(todo.map(task => task.recordDate).filter(Boolean)).size;
  body.push(paragraph(`共 ${todo.length} 项，完成 ${done} 项（${rate}%）。`));
  body.push(paragraph(`有记录 ${active} / ${days} 天。`));
  body.push(heading(3, '按周'));
  const weeks: string[] = [];
  for (let index = 0; ; index++) {
    const weekStart = addDays(start, index * 7);
    const weekEnd = addDays(weekStart, 6) < end ? addDays(weekStart, 6) : end;
    const weekTasks = todo.filter(task => !!task.recordDate && task.recordDate >= weekStart && task.recordDate <= weekEnd);
    const weekDone = weekTasks.filter(task => task.completed).length;
    weeks.push(`第 ${index + 1} 周（${weekStart.slice(5)} - ${weekEnd.slice(5)}）：${weekDone} / ${weekTasks.length}`);
    if (weekEnd >= end) break;
  }
  body.push(bulletList(weeks));
  body.push(heading(3, '习惯'));
  if (!data.habits.length) body.push(paragraph('没有启用中的习惯。'));
  else {
    body.push(bulletList(data.habits.map(habit => {
      const total = data.occurrences.filter(item => item.habitId === habit.id).length;
      const hit = data.occurrences.filter(item => item.habitId === habit.id && item.completed).length;
      return `${habit.title}：${hit} / ${total} 天`;
    })));
  }
  return body;
}

async function reportIn(tx: Tx, ownerId: string, folderTitle: string, title: string, template: ReportNode) {
  const documents = await ensureFolder(tx, ownerId, '文档', null);
  const folderId = await ensureFolder(tx, ownerId, folderTitle, documents);
  return ensureReport(tx, ownerId, folderId, title, template);
}

async function weekReport(tx: Tx, ownerId: string, weekStart: string) {
  const id = await reportIn(tx, ownerId, '周报', `${isoWeekYear(weekStart)}年第${isoWeek(weekStart)}周周报`, weeklyTemplate());
  const data = await collect(tx, ownerId, weekStart, addDays(weekStart, 5));
  if (hasData(data)) await appendSection(tx, id, '本周回顾', weekBody(data, weekStart, 6));
  return id;
}

async function monthReport(tx: Tx, ownerId: string, monthEnd: string, start: string, end: string) {
  const id = await reportIn(tx, ownerId, '月报', `${monthLabel(monthEnd)}报`, monthlyTemplate());
  const data = await collect(tx, ownerId, start, end);
  if (hasData(data)) await appendSection(tx, id, '本月回顾', monthBody(data, start, end));
  return id;
}

/** 周报在周日 0 点创建（覆盖刚结束的周），月报在该月最后一天创建；错过的周期下次打开时补建。 */
export async function ensureReports(ownerId: string, date?: string) {
  return transact(ownerId, async tx => {
    const user = await tx.user.findUniqueOrThrow({ where: { id: ownerId }, select: { timezone: true } });
    const today = date ?? new Intl.DateTimeFormat('en-CA', { timeZone: user.timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

    const weekStart = startOfWeek(today);
    if (weekdayIndex(today) === 6) await weekReport(tx, ownerId, weekStart);

    const previousStart = addDays(weekStart, -7);
    if (hasData(await collect(tx, ownerId, previousStart, addDays(previousStart, 5)))) {
      await weekReport(tx, ownerId, previousStart);
    }

    const monthStart = startOfMonth(today);
    const monthEnd = endOfMonth(today);
    if (today === monthEnd) await monthReport(tx, ownerId, today, monthStart, monthEnd);

    const previousEnd = addDays(monthStart, -1);
    const previousMonthStart = startOfMonth(previousEnd);
    if (hasData(await collect(tx, ownerId, previousMonthStart, previousEnd))) {
      await monthReport(tx, ownerId, previousEnd, previousMonthStart, previousEnd);
    }

    return { ok: true };
  });
}

export async function markReportRead(ownerId: string, documentId: string) {
  return transact(ownerId, async tx => {
    await ownedNode(tx, ownerId, documentId);
    await tx.document.updateMany({ where: { nodeId: documentId }, data: { reportPending: false } });
    return { ok: true };
  });
}
