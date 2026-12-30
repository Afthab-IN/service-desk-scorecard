/**
 * US Eastern time without the host time zone.
 *
 * Every Cedarline clinic is on Eastern time, so all ticket math runs on Eastern wall-clock time.
 * Instants are UTC milliseconds. A "local" value is a millisecond count whose UTC fields equal the
 * Eastern wall clock (read it with getUTCHours and friends). The rules are the US rules in force
 * since 2007: daylight time starts the second Sunday of March at 02:00 standard time and ends the
 * first Sunday of November at 02:00 daylight time.
 */

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

const EST = -5 * 60;
const EDT = -4 * 60;

/** Day of month of the nth given weekday (0 = Sunday) in a month (0-based). */
export function nthWeekday(year: number, month: number, weekday: number, n: number): number {
  const first = new Date(Date.UTC(year, month, 1)).getUTCDay();
  return 1 + ((weekday - first + 7) % 7) + (n - 1) * 7;
}

/** Day of month of the last given weekday in a month. */
export function lastWeekday(year: number, month: number, weekday: number): number {
  const days = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const lastDow = new Date(Date.UTC(year, month, days)).getUTCDay();
  return days - ((lastDow - weekday + 7) % 7);
}

/** Instant daylight time starts: 02:00 EST = 07:00 UTC on the second Sunday of March. */
export function dstStartUtc(year: number): number {
  return Date.UTC(year, 2, nthWeekday(year, 2, 0, 2), 7);
}

/** Instant daylight time ends: 02:00 EDT = 06:00 UTC on the first Sunday of November. */
export function dstEndUtc(year: number): number {
  return Date.UTC(year, 10, nthWeekday(year, 10, 0, 1), 6);
}

/** Offset from UTC in minutes for an instant: -240 in daylight time, -300 otherwise. */
export function offsetMinutes(utc: number): number {
  const year = new Date(utc).getUTCFullYear();
  return utc >= dstStartUtc(year) && utc < dstEndUtc(year) ? EDT : EST;
}

export function toLocal(utc: number): number {
  return utc + offsetMinutes(utc) * MINUTE;
}

/**
 * Instant for an Eastern wall-clock time. A time inside the spring-forward gap (02:00 to 02:59 on
 * the March change) does not exist and moves forward one hour; a time in the repeated autumn hour
 * resolves to its first (daylight) occurrence.
 */
export function fromLocal(local: number): number {
  const asDaylight = local - EDT * MINUTE;
  if (toLocal(asDaylight) === local) return asDaylight;
  const asStandard = local - EST * MINUTE;
  if (toLocal(asStandard) === local) return asStandard;
  // In the gap: neither reading round-trips. Use the standard reading, which lands one hour later.
  return asStandard;
}

/** Eastern calendar date of an instant, as YYYY-MM-DD. */
export function dayKey(utc: number): string {
  return localDayKey(toLocal(utc));
}

export function localDayKey(local: number): string {
  return new Date(local).toISOString().slice(0, 10);
}

/** Local midnight (as a local value) for a day key. */
export function dayStartLocal(key: string): number {
  const [y, m, d] = key.split('-').map(Number) as [number, number, number];
  return Date.UTC(y, m - 1, d);
}

/** UTC instant of Eastern midnight starting a day. */
export function dayStartUtc(key: string): number {
  return fromLocal(dayStartLocal(key));
}

export function addDays(key: string, n: number): string {
  return localDayKey(dayStartLocal(key) + n * DAY);
}

/** 0 = Sunday ... 6 = Saturday, for a day key. */
export function weekdayOf(key: string): number {
  return new Date(dayStartLocal(key)).getUTCDay();
}

/** Monday of the week containing the day. */
export function mondayOf(key: string): string {
  const dow = weekdayOf(key);
  return addDays(key, dow === 0 ? -6 : 1 - dow);
}

/** Eastern hour (0 to 23) and weekday of an instant. */
export function localParts(utc: number): { weekday: number; hour: number; minute: number; key: string } {
  const d = new Date(toLocal(utc));
  return {
    weekday: d.getUTCDay(),
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
    key: d.toISOString().slice(0, 10),
  };
}

export function daysBetween(fromKey: string, toKey: string): number {
  return Math.round((dayStartLocal(toKey) - dayStartLocal(fromKey)) / DAY);
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
const MONTHS_LONG = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

export function weekdayName(dow: number): string {
  return WEEKDAYS[dow] ?? '';
}

export function monthName(month0: number, long = false): string {
  return (long ? MONTHS_LONG[month0] : MONTHS[month0]) ?? '';
}

/** "Wed 14 Oct" */
export function shortDay(key: string): string {
  const d = new Date(dayStartLocal(key));
  return `${weekdayName(d.getUTCDay())} ${d.getUTCDate()} ${monthName(d.getUTCMonth())}`;
}

/** "14 Oct 2026" */
export function longDay(key: string): string {
  const d = new Date(dayStartLocal(key));
  return `${d.getUTCDate()} ${monthName(d.getUTCMonth())} ${d.getUTCFullYear()}`;
}

/** "14 Oct, 09:05" in Eastern time. */
export function stamp(utc: number): string {
  const d = new Date(toLocal(utc));
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${d.getUTCDate()} ${monthName(d.getUTCMonth())}, ${hh}:${mm}`;
}

/** "2026-10-14 09:05" in Eastern time (for CSV). */
export function isoLocal(utc: number): string {
  return new Date(toLocal(utc)).toISOString().slice(0, 16).replace('T', ' ');
}

/** Parses "YYYY-MM-DD HH:MM" (or with a T) as Eastern time. Returns null when malformed. */
export function parseLocal(text: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})$/.exec(text.trim());
  if (!m) return null;
  const [, y, mo, d, h, mi] = m.map(Number) as [number, number, number, number, number, number];
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59) return null;
  const local = Date.UTC(y, mo - 1, d, h, mi);
  if (new Date(local).getUTCDate() !== d) return null;
  return fromLocal(local);
}
