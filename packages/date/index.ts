import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';
import { addDays, format, isValid, parse } from 'date-fns';
export function dateOnly(value: string): string {
  const normalized = value.trim().replace(/\//g, '-');
  const d = parse(normalized, 'yyyy-M-d', new Date(2000, 0, 1));
  if (!isValid(d) || format(d, 'yyyy-M-d') !== normalized.replace(/-(0+)(\d)/g, '-$2')) throw new Error('请输入有效日期');
  return format(d, 'yyyy-MM-dd');
}
export const today = (zone = Intl.DateTimeFormat().resolvedOptions().timeZone) => formatInTimeZone(new Date(), zone, 'yyyy-MM-dd');
export const shiftDay = (d: string, n: number) => format(addDays(parse(d, 'yyyy-MM-dd', new Date()), n), 'yyyy-MM-dd');
export const localTime = (stamp: string | null, zone: string) => stamp ? formatInTimeZone(stamp, zone, 'HH:mm') : '';
export const timestamp = (date: string, time: string, zone: string) => fromZonedTime(`${date}T${time}:00`, zone).toISOString();
/** Move by calendar date, preserving local clock and a multi-day end offset across DST. */
export function rescheduleTimestamp(stamp:Date|string,fromDate:string,toDate:string,zone:string):string{
 const localDate=formatInTimeZone(stamp,zone,'yyyy-MM-dd');
 const offset=Math.round((Date.parse(localDate)-Date.parse(fromDate))/86400000);
 return fromZonedTime(`${shiftDay(toDate,offset)}T${formatInTimeZone(stamp,zone,'HH:mm:ss.SSS')}`,zone).toISOString();
}
