import { addDays, dayStartUtc, longDay, mondayOf, monthName, shortDay } from './time';

export type PeriodKind = 'year' | 'quarter' | 'month' | 'week' | 'day';

export interface Period {
  id: string;
  kind: PeriodKind;
  label: string;
  /** First and last day keys, inclusive. */
  firstDay: string;
  lastDay: string;
  /** UTC instants, end exclusive (Eastern midnight after the last day). */
  start: number;
  end: number;
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function make(id: string, kind: PeriodKind, label: string, firstDay: string, lastDay: string): Period {
  return {
    id,
    kind,
    label,
    firstDay,
    lastDay,
    start: dayStartUtc(firstDay),
    end: dayStartUtc(addDays(lastDay, 1)),
  };
}

function lastOfMonth(y: number, m1: number): string {
  return `${y}-${pad(m1)}-${pad(new Date(Date.UTC(y, m1, 0)).getUTCDate())}`;
}

export function yearPeriod(y: number): Period {
  return make(String(y), 'year', String(y), `${y}-01-01`, `${y}-12-31`);
}

export function quarterPeriod(y: number, q: number): Period {
  const m1 = (q - 1) * 3 + 1;
  return make(`${y}-Q${q}`, 'quarter', `Q${q} ${y}`, `${y}-${pad(m1)}-01`, lastOfMonth(y, m1 + 2));
}

export function monthPeriod(y: number, m1: number): Period {
  return make(
    `${y}-${pad(m1)}`,
    'month',
    `${monthName(m1 - 1, true)} ${y}`,
    `${y}-${pad(m1)}-01`,
    lastOfMonth(y, m1),
  );
}

/** Monday to Sunday week. Leadership reports cover the clinic week, Saturday included. */
export function weekPeriod(mondayKey: string): Period {
  const monday = mondayOf(mondayKey);
  const sunday = addDays(monday, 6);
  return make(`W${monday}`, 'week', `Week of ${longDay(monday)}`, monday, sunday);
}

export function dayPeriod(key: string): Period {
  return make(`D${key}`, 'day', shortDay(key), key, key);
}

export function parsePeriod(id: string): Period | null {
  let m = /^(\d{4})$/.exec(id);
  if (m) return yearPeriod(Number(m[1]));
  m = /^(\d{4})-Q([1-4])$/.exec(id);
  if (m) return quarterPeriod(Number(m[1]), Number(m[2]));
  m = /^(\d{4})-(\d{2})$/.exec(id);
  if (m && Number(m[2]) >= 1 && Number(m[2]) <= 12) return monthPeriod(Number(m[1]), Number(m[2]));
  m = /^W(\d{4}-\d{2}-\d{2})$/.exec(id);
  if (m && isDayKey(m[1]!)) return weekPeriod(m[1]!);
  m = /^D(\d{4}-\d{2}-\d{2})$/.exec(id);
  if (m && isDayKey(m[1]!)) return dayPeriod(m[1]!);
  return null;
}

export function isDayKey(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** The period of the same kind immediately before. */
export function previousPeriod(p: Period): Period {
  const [y, m] = p.firstDay.split('-').map(Number) as [number, number];
  switch (p.kind) {
    case 'year':
      return yearPeriod(y - 1);
    case 'quarter': {
      const q = Math.floor((m - 1) / 3) + 1;
      return q === 1 ? quarterPeriod(y - 1, 4) : quarterPeriod(y, q - 1);
    }
    case 'month':
      return m === 1 ? monthPeriod(y - 1, 12) : monthPeriod(y, m - 1);
    case 'week':
      return weekPeriod(addDays(p.firstDay, -7));
    case 'day':
      return dayPeriod(addDays(p.firstDay, -1));
  }
}

export function nextPeriod(p: Period): Period {
  const [y, m] = p.firstDay.split('-').map(Number) as [number, number];
  switch (p.kind) {
    case 'year':
      return yearPeriod(y + 1);
    case 'quarter': {
      const q = Math.floor((m - 1) / 3) + 1;
      return q === 4 ? quarterPeriod(y + 1, 1) : quarterPeriod(y, q + 1);
    }
    case 'month':
      return m === 12 ? monthPeriod(y + 1, 1) : monthPeriod(y, m + 1);
    case 'week':
      return weekPeriod(addDays(p.firstDay, 7));
    case 'day':
      return dayPeriod(addDays(p.firstDay, 1));
  }
}

/** Days of a period, inclusive. */
export function daysOf(p: Period): string[] {
  const out: string[] = [];
  for (let d = p.firstDay; d <= p.lastDay; d = addDays(d, 1)) out.push(d);
  return out;
}

/** Mondays of every week that overlaps [firstDay, lastDay]. */
export function weeksBetween(firstDay: string, lastDay: string): string[] {
  const out: string[] = [];
  for (let d = mondayOf(firstDay); d <= lastDay; d = addDays(d, 7)) out.push(d);
  return out;
}

/** Number of calendar days a period overlaps a data window, for annualising counts. */
export function overlapDays(p: Period, firstDay: string, lastDay: string): number {
  const a = p.firstDay > firstDay ? p.firstDay : firstDay;
  const b = p.lastDay < lastDay ? p.lastDay : lastDay;
  if (a > b) return 0;
  return Math.round((dayStartUtc(addDays(b, 1)) - dayStartUtc(a)) / 86_400_000);
}
