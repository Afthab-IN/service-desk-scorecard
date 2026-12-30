import {
  DAY,
  addDays,
  dayKey,
  dayStartLocal,
  fromLocal,
  lastWeekday,
  localDayKey,
  nthWeekday,
  toLocal,
  weekdayOf,
} from './time';

/** Opening window for one weekday, in minutes after local midnight. */
export interface Window {
  open: number;
  close: number;
}

export interface Holiday {
  date: string;
  name: string;
}

export interface ClinicCalendar {
  /** Index 0 = Sunday. null = closed all day. */
  hours: readonly (Window | null)[];
  holidays: ReadonlyMap<string, string>;
}

/** Cedarline clinic hours: Monday to Friday 8:00 to 18:00, Saturday 8:00 to 12:00, Sunday closed. */
export const CLINIC_HOURS: readonly (Window | null)[] = [
  null,
  { open: 8 * 60, close: 18 * 60 },
  { open: 8 * 60, close: 18 * 60 },
  { open: 8 * 60, close: 18 * 60 },
  { open: 8 * 60, close: 18 * 60 },
  { open: 8 * 60, close: 18 * 60 },
  { open: 8 * 60, close: 12 * 60 },
];

function key(y: number, m0: number, d: number): string {
  return `${y}-${String(m0 + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/**
 * Clinic closure days for a year. Six holidays; the clinics close on the day itself. When the day
 * falls on a Sunday the clinics also close the Monday after, and when it falls on a Saturday they
 * also close the Friday before (the federal observed-day rule).
 */
export function clinicHolidays(year: number): Holiday[] {
  const fixed: Holiday[] = [
    { date: key(year, 0, 1), name: "New Year's Day" },
    { date: key(year, 4, lastWeekday(year, 4, 1)), name: 'Memorial Day' },
    { date: key(year, 6, 4), name: 'Independence Day' },
    { date: key(year, 8, nthWeekday(year, 8, 1, 1)), name: 'Labor Day' },
    { date: key(year, 10, nthWeekday(year, 10, 4, 4)), name: 'Thanksgiving' },
    { date: key(year, 11, 25), name: 'Christmas Day' },
  ];
  const out: Holiday[] = [];
  for (const h of fixed) {
    const dow = weekdayOf(h.date);
    if (dow === 6) out.push({ date: addDays(h.date, -1), name: `${h.name} (observed)` });
    out.push(h);
    if (dow === 0) out.push({ date: addDays(h.date, 1), name: `${h.name} (observed)` });
  }
  return out;
}

export function cedarlineCalendar(years: readonly number[]): ClinicCalendar {
  const holidays = new Map<string, string>();
  for (const y of years) for (const h of clinicHolidays(y)) holidays.set(h.date, h.name);
  return { hours: CLINIC_HOURS, holidays };
}

/** Local open and close (local values) for a day, or null when the clinics are closed. */
export function openWindow(cal: ClinicCalendar, day: string): [number, number] | null {
  if (cal.holidays.has(day)) return null;
  const w = cal.hours[weekdayOf(day)];
  if (!w) return null;
  const start = dayStartLocal(day);
  return [start + w.open * 60_000, start + w.close * 60_000];
}

export function isBusinessTime(cal: ClinicCalendar, utc: number): boolean {
  const w = openWindow(cal, dayKey(utc));
  if (!w) return false;
  const l = toLocal(utc);
  return l >= w[0] && l < w[1];
}

/** True when an instant is outside clinic hours (evenings, Sundays, the Saturday afternoon, holidays). */
export function isAfterHours(cal: ClinicCalendar, utc: number): boolean {
  return !isBusinessTime(cal, utc);
}

export function isBusinessDay(cal: ClinicCalendar, day: string): boolean {
  return openWindow(cal, day) !== null;
}

/**
 * Business milliseconds between two instants: the overlap of [a, b) with the clinic opening
 * windows. Daylight-time changes happen at 02:00 when the clinics are shut, so wall-clock
 * arithmetic inside a window is exact.
 */
export function businessMsBetween(cal: ClinicCalendar, a: number, b: number): number {
  if (!(b > a)) return 0;
  const la = toLocal(a);
  const lb = toLocal(b);
  let total = 0;
  for (let d = localDayKey(la); ; d = addDays(d, 1)) {
    const start = dayStartLocal(d);
    if (start >= lb) break;
    const w = openWindow(cal, d);
    if (w) {
      const lo = Math.max(la, w[0]);
      const hi = Math.min(lb, w[1]);
      if (hi > lo) total += hi - lo;
    }
  }
  return total;
}

/** Instant reached after spending `ms` of business time from `start`. */
export function addBusinessMs(cal: ClinicCalendar, start: number, ms: number): number {
  let remaining = ms;
  let local = toLocal(start);
  // Bound the walk: no calendar has more than a few weeks of closure in a row.
  for (let guard = 0; guard < 3660; guard++) {
    const d = localDayKey(local);
    const w = openWindow(cal, d);
    if (w && local < w[1]) {
      const from = Math.max(local, w[0]);
      const avail = w[1] - from;
      if (remaining <= avail) return fromLocal(from + remaining);
      remaining -= avail;
    }
    local = dayStartLocal(d) + DAY;
  }
  throw new Error('addBusinessMs: no business time found within ten years');
}

/** Business days (whole opening windows) between two day keys, counting neither end. */
export function businessDaysBetween(cal: ClinicCalendar, fromKey: string, toKey: string): number {
  let n = 0;
  for (let d = addDays(fromKey, 1); d < toKey; d = addDays(d, 1)) if (isBusinessDay(cal, d)) n++;
  return n;
}
