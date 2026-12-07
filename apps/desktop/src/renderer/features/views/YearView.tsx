import { useMemo, useState } from 'react';
import { addDays, format, getDaysInMonth, getISOWeek, startOfWeek } from 'date-fns';

type Granularity = 'month' | 'week';

const at = (year: number, month: number, day: number) => new Date(year, month - 1, day, 12);
const key = (date: Date) => format(date, 'yyyy-MM-dd');

function stateOf(date: Date, today: Date): 'past' | 'future' | 'today' {
  const value = key(date);
  const current = key(today);
  if (value === current) return 'today';
  return value < current ? 'past' : 'future';
}

export function YearView({ year, today, onPick }: { year: number; today: string; onPick: (date: string) => void }) {
  const [granularity, setGranularity] = useState<Granularity>('month');
  const todayDate = useMemo(() => new Date(`${today}T12:00:00`), [today]);
  const currentMonth = todayDate.getFullYear() === year ? todayDate.getMonth() + 1 : null;
  const currentWeek = key(startOfWeek(todayDate, { weekStartsOn: 1 }));

  const months = useMemo(() => Array.from({ length: 12 }, (_, index) => {
    const month = index + 1;
    const first = at(year, month, 1);
    return {
      month,
      days: getDaysInMonth(first),
      lead: (first.getDay() + 6) % 7
    };
  }), [year]);

  const weeks = useMemo(() => {
    const rows: Date[] = [];
    const last = startOfWeek(at(year, 12, 31), { weekStartsOn: 1 });
    for (let cursor = startOfWeek(at(year, 1, 1), { weekStartsOn: 1 }); cursor <= last; cursor = addDays(cursor, 7)) rows.push(cursor);
    return rows;
  }, [year]);

  return (
    <div className="year-view">
      <div className="year-toolbar">
        <div className="segmented year-scale">
          {([['month', '月'], ['week', '周']] as const).map(([value, label]) => (
            <button key={value} className={granularity === value ? 'selected' : ''} onClick={() => setGranularity(value)}>{label}</button>
          ))}
        </div>
        <span className="year-hint">{year} 年</span>
      </div>

      {granularity === 'month' ? (
        <div className="year-months">
          {months.map(item => (
            <section className={`year-month ${currentMonth === item.month ? 'current' : ''}`} key={item.month}>
              <header>{item.month} 月</header>
              <div className="year-month-grid">
                {Array.from({ length: item.lead }, (_, index) => <span className="year-cell blank" key={`b${index}`} />)}
                {Array.from({ length: item.days }, (_, index) => {
                  const day = index + 1;
                  const date = at(year, item.month, day);
                  return (
                    <button
                      type="button"
                      key={day}
                      className={`year-cell ${stateOf(date, todayDate)}`}
                      title={key(date)}
                      onClick={() => onPick(key(date))}
                    >{day}</button>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      ) : (
        <div className="year-weeks">
          {weeks.map(week => {
            const active = key(week) === currentWeek;
            return (
              <div className={`year-week ${active ? 'current' : ''}`} key={key(week)}>
                <span className="year-week-no">{getISOWeek(week)}</span>
                {Array.from({ length: 7 }, (_, index) => {
                  const date = addDays(week, index);
                  if (date.getFullYear() !== year) return <span className="year-cell blank" key={index} />;
                  return (
                    <button
                      type="button"
                      key={index}
                      className={`year-cell ${stateOf(date, todayDate)}`}
                      title={key(date)}
                      onClick={() => onPick(key(date))}
                    >{date.getDate()}</button>
                  );
                })}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
