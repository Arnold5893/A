import { addDays, addMonths, addYears, format, parseISO } from 'date-fns';

export type RelativeDateFilter = { direction: 'past' | 'future'; amount: number; unit: 'day' | 'week' | 'month' | 'year' };
export function relativeDateRange(date: string, filter: RelativeDateFilter) {
 const amount = Math.max(1, Math.min(999, Math.trunc(filter.amount) || 1)) * (filter.direction === 'past' ? -1 : 1);
 const base = parseISO(date);
 const boundary = format(filter.unit === 'month' ? addMonths(base, amount) : filter.unit === 'year' ? addYears(base, amount) : addDays(base, amount * (filter.unit === 'week' ? 7 : 1)), 'yyyy-MM-dd');
 return filter.direction === 'past' ? { start: boundary, end: date } : { start: date, end: boundary };
}
