import { describe, expect, it } from 'vitest';
import {
  daysOf,
  monthPeriod,
  nextPeriod,
  overlapDays,
  parsePeriod,
  previousPeriod,
  quarterPeriod,
  weekPeriod,
  weeksBetween,
  yearPeriod,
} from './periods';
import { at } from './fixtures.test-helpers';

describe('periods', () => {
  it('parses ids and rejects junk', () => {
    expect(parsePeriod('2026')?.label).toBe('2026');
    expect(parsePeriod('2026-Q4')?.firstDay).toBe('2026-10-01');
    expect(parsePeriod('2026-02')?.lastDay).toBe('2026-02-28');
    expect(parsePeriod('W2026-10-14')?.firstDay).toBe('2026-10-12');
    expect(parsePeriod('D2026-10-14')?.label).toBe('Wed 14 Oct');
    for (const bad of ['2026-13', 'W2026-02-30', 'Q4', '', 'D2026-1-1']) expect(parsePeriod(bad)).toBeNull();
  });

  it('starts and ends at Eastern midnight', () => {
    const m = monthPeriod(2026, 11);
    expect(m.start).toBe(at('2026-11-01 00:00'));
    expect(m.end).toBe(at('2026-12-01 00:00'));
  });

  it('steps back and forward across year ends', () => {
    expect(previousPeriod(monthPeriod(2026, 1)).id).toBe('2025-12');
    expect(previousPeriod(quarterPeriod(2026, 1)).id).toBe('2025-Q4');
    expect(nextPeriod(quarterPeriod(2026, 4)).id).toBe('2027-Q1');
    expect(previousPeriod(weekPeriod('2026-01-01')).id).toBe('W2025-12-22');
    expect(nextPeriod(yearPeriod(2026)).id).toBe('2027');
  });

  it('lists days, weeks and overlap', () => {
    expect(daysOf(weekPeriod('2026-10-14'))).toHaveLength(7);
    expect(weeksBetween('2026-01-01', '2026-01-31')).toEqual([
      '2025-12-29',
      '2026-01-05',
      '2026-01-12',
      '2026-01-19',
      '2026-01-26',
    ]);
    expect(overlapDays(yearPeriod(2026), '2026-01-01', '2026-12-30')).toBe(364);
    expect(overlapDays(monthPeriod(2026, 3), '2026-01-01', '2026-12-30')).toBe(31);
    expect(overlapDays(monthPeriod(2027, 3), '2026-01-01', '2026-12-30')).toBe(0);
  });
});
