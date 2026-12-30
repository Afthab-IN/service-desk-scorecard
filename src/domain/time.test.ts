import { describe, expect, it } from 'vitest';
import {
  HOUR,
  addDays,
  dayKey,
  dstEndUtc,
  dstStartUtc,
  fromLocal,
  localParts,
  mondayOf,
  offsetMinutes,
  parseLocal,
  shortDay,
  toLocal,
  weekdayOf,
} from './time';

const intlParts = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function viaIntl(utc: number): string {
  const p = Object.fromEntries(intlParts.formatToParts(utc).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
}

function viaOurs(utc: number): string {
  return new Date(toLocal(utc)).toISOString().slice(0, 16).replace('T', ' ');
}

describe('US Eastern time', () => {
  it('puts the 2026 changes on 8 March and 1 November', () => {
    expect(new Date(dstStartUtc(2026)).toISOString()).toBe('2026-03-08T07:00:00.000Z');
    expect(new Date(dstEndUtc(2026)).toISOString()).toBe('2026-11-01T06:00:00.000Z');
    expect(new Date(dstStartUtc(2027)).toISOString()).toBe('2027-03-14T07:00:00.000Z');
    expect(new Date(dstEndUtc(2027)).toISOString()).toBe('2027-11-07T06:00:00.000Z');
  });

  it('switches offset exactly at the change instant', () => {
    const s = dstStartUtc(2026);
    expect(offsetMinutes(s - 1)).toBe(-300);
    expect(offsetMinutes(s)).toBe(-240);
    const e = dstEndUtc(2026);
    expect(offsetMinutes(e - 1)).toBe(-240);
    expect(offsetMinutes(e)).toBe(-300);
  });

  it('agrees with the platform time zone database every 37 minutes across two years', () => {
    const start = Date.UTC(2025, 11, 20);
    const end = Date.UTC(2027, 11, 31);
    let checked = 0;
    for (let t = start; t < end; t += 37 * 60_000) {
      expect(viaOurs(t)).toBe(viaIntl(t));
      checked++;
    }
    expect(checked).toBeGreaterThan(25_000);
  });

  it('round-trips local wall-clock times', () => {
    for (const s of ['2026-01-15 08:00', '2026-07-04 23:59', '2026-11-01 00:30', '2026-03-08 03:00']) {
      expect(viaOurs(parseLocal(s)!)).toBe(s);
    }
  });

  it('moves a time in the spring gap forward and resolves the repeated autumn hour to daylight time', () => {
    const gap = fromLocal(Date.UTC(2026, 2, 8, 2, 30));
    expect(viaOurs(gap)).toBe('2026-03-08 03:30');
    const repeated = fromLocal(Date.UTC(2026, 10, 1, 1, 30));
    expect(new Date(repeated).toISOString()).toBe('2026-11-01T05:30:00.000Z');
  });

  it('reads the Eastern date, not the UTC date, near midnight', () => {
    // 03:30 UTC on 15 Oct is 23:30 on 14 Oct in Eastern daylight time.
    expect(dayKey(Date.UTC(2026, 9, 15, 3, 30))).toBe('2026-10-14');
    expect(localParts(Date.UTC(2026, 9, 15, 3, 30))).toMatchObject({ weekday: 3, hour: 23 });
  });

  it('formats and steps days', () => {
    expect(shortDay('2026-10-14')).toBe('Wed 14 Oct');
    expect(shortDay('2026-12-30')).toBe('Wed 30 Dec');
    expect(weekdayOf('2026-01-01')).toBe(4);
    expect(mondayOf('2026-10-18')).toBe('2026-10-12');
    expect(mondayOf('2026-10-12')).toBe('2026-10-12');
    expect(addDays('2026-03-07', 2)).toBe('2026-03-09');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });

  it('rejects malformed or impossible local times', () => {
    expect(parseLocal('2026-02-30 09:00')).toBeNull();
    expect(parseLocal('2026-13-01 09:00')).toBeNull();
    expect(parseLocal('2026-01-01 24:00')).toBeNull();
    expect(parseLocal('14/10/2026 09:00')).toBeNull();
    expect(parseLocal('2026-10-14T09:05')).toBe(Date.UTC(2026, 9, 14, 13, 5));
    expect(parseLocal('2026-01-14 09:05')! - Date.UTC(2026, 0, 14, 9, 5)).toBe(5 * HOUR);
  });
});
