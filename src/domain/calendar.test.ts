import { describe, expect, it } from 'vitest';
import {
  addBusinessMs,
  businessDaysBetween,
  businessMsBetween,
  clinicHolidays,
  isAfterHours,
  isBusinessDay,
  openWindow,
} from './calendar';
import { mulberry32 } from './prng';
import { HOUR, MINUTE } from './time';
import { at, cal } from './fixtures.test-helpers';

const hoursBetween = (a: string, b: string) => businessMsBetween(cal, at(a), at(b)) / HOUR;

describe('clinic holidays', () => {
  it('lists 2026 with the Saturday Independence Day also closing Friday 3 July', () => {
    expect(clinicHolidays(2026)).toEqual([
      { date: '2026-01-01', name: "New Year's Day" },
      { date: '2026-05-25', name: 'Memorial Day' },
      { date: '2026-07-03', name: 'Independence Day (observed)' },
      { date: '2026-07-04', name: 'Independence Day' },
      { date: '2026-09-07', name: 'Labor Day' },
      { date: '2026-11-26', name: 'Thanksgiving' },
      { date: '2026-12-25', name: 'Christmas Day' },
    ]);
  });

  it('closes the Monday after a Sunday holiday and the Friday before a Saturday one', () => {
    const y2027 = clinicHolidays(2027).map((h) => h.date);
    expect(y2027).toContain('2027-07-05'); // 4 July 2027 is a Sunday
    expect(y2027).toContain('2027-12-24'); // 25 December 2027 is a Saturday
    expect(y2027).toContain('2027-05-31');
    expect(y2027).toContain('2027-11-25');
  });

  it('knows open days, half days and closures', () => {
    expect(openWindow(cal, '2026-10-14')).not.toBeNull();
    expect(isBusinessDay(cal, '2026-10-18')).toBe(false); // Sunday
    expect(isBusinessDay(cal, '2026-07-03')).toBe(false); // observed holiday
    expect(isBusinessDay(cal, '2026-10-17')).toBe(true); // Saturday half day
  });
});

describe('after-hours classification', () => {
  it.each([
    ['2026-10-14 07:59', true],
    ['2026-10-14 08:00', false],
    ['2026-10-14 17:59', false],
    ['2026-10-14 18:00', true],
    ['2026-10-17 11:59', false],
    ['2026-10-17 12:00', true],
    ['2026-10-18 10:00', true],
    ['2026-11-26 10:00', true],
    ['2026-03-09 08:30', false],
  ])('%s after hours: %s', (t, expected) => {
    expect(isAfterHours(cal, at(t))).toBe(expected);
  });
});

describe('business hours between two instants', () => {
  it('counts the overlap inside one day', () => {
    expect(hoursBetween('2026-10-14 09:00', '2026-10-14 11:30')).toBe(2.5);
    expect(hoursBetween('2026-10-14 06:00', '2026-10-14 08:30')).toBe(0.5);
    expect(hoursBetween('2026-10-14 17:00', '2026-10-14 22:00')).toBe(1);
    expect(hoursBetween('2026-10-14 19:00', '2026-10-15 07:00')).toBe(0);
  });

  it('runs Friday evening to Monday morning through the Saturday half day only', () => {
    expect(hoursBetween('2026-10-16 17:00', '2026-10-19 09:00')).toBe(1 + 4 + 1);
  });

  it('skips holidays', () => {
    // Wed 25 Nov 17:00 to Fri 27 Nov 09:00: one hour Wednesday, Thanksgiving closed, one hour Friday.
    expect(hoursBetween('2026-11-25 17:00', '2026-11-27 09:00')).toBe(2);
    // The Independence Day weekend: Thu 2 Jul 17:00 to Mon 6 Jul 09:00 has 1 + 0 + 0 + 0 + 1 hours.
    expect(hoursBetween('2026-07-02 17:00', '2026-07-06 09:00')).toBe(2);
  });

  it('is not thrown by the daylight-time weekends', () => {
    expect(hoursBetween('2026-03-06 17:00', '2026-03-09 09:00')).toBe(6);
    expect(hoursBetween('2026-10-30 17:00', '2026-11-02 09:00')).toBe(6);
  });

  it('is zero for an empty or reversed interval', () => {
    expect(hoursBetween('2026-10-14 10:00', '2026-10-14 10:00')).toBe(0);
    expect(hoursBetween('2026-10-14 11:00', '2026-10-14 10:00')).toBe(0);
  });

  it('adds business time across a weekend and a holiday', () => {
    // Wed 25 Nov 16:00 + 5 h: 2 h Wednesday, Thanksgiving closed, 3 h Friday from 08:00.
    expect(addBusinessMs(cal, at('2026-11-25 16:00'), 5 * HOUR)).toBe(at('2026-11-27 11:00'));
    // From Saturday 11:00, 3 h: 1 h Saturday, Sunday closed, 2 h Monday.
    expect(addBusinessMs(cal, at('2026-10-17 11:00'), 3 * HOUR)).toBe(at('2026-10-19 10:00'));
    // Starting after hours waits for the next opening.
    expect(addBusinessMs(cal, at('2026-10-14 20:00'), 30 * MINUTE)).toBe(at('2026-10-15 08:30'));
  });

  it('is the exact inverse of addBusinessMs for random starts and durations', () => {
    const r = mulberry32(7);
    const base = at('2026-01-01 00:00');
    for (let i = 0; i < 400; i++) {
      const start = base + Math.floor(r() * 360 * 24) * HOUR + Math.floor(r() * 60) * MINUTE;
      const dur = Math.floor(r() * 80 * 60) * MINUTE;
      const end = addBusinessMs(cal, start, dur);
      expect(businessMsBetween(cal, start, end)).toBe(dur);
    }
  });

  it('counts whole business days between two dates', () => {
    expect(businessDaysBetween(cal, '2026-10-12', '2026-10-19')).toBe(5); // Tue to Sat
    expect(businessDaysBetween(cal, '2026-11-25', '2026-11-27')).toBe(0);
  });
});
