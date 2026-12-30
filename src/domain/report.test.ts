import { describe, expect, it } from 'vitest';
import { allFacts, byCategory, scorecard } from './metrics';
import { monthPeriod, previousPeriod } from './periods';
import { deltaText, fmtHours, fmtMinutes, fmtPct, highlights, kpis, verdict, type Kpi } from './report';
import { at, cal, ticket } from './fixtures.test-helpers';

const k = (over: Partial<Kpi>): Kpi => ({
  id: 'x',
  label: 'X',
  value: 10,
  previous: 10,
  format: 'count',
  better: 'down',
  ...over,
});

describe('KPI verdicts', () => {
  it('judges direction by what is good for the KPI', () => {
    expect(verdict(k({ value: 90, previous: 100 }))).toBe('better');
    expect(verdict(k({ value: 110, previous: 100 }))).toBe('worse');
    expect(verdict(k({ value: 95, previous: 90, format: 'pct', better: 'up' }))).toBe('better');
    expect(verdict(k({ value: 90.4, previous: 90, format: 'pct', better: 'up' }))).toBe('flat');
    expect(verdict(k({ value: 102, previous: 100 }))).toBe('flat');
    expect(verdict(k({ previous: null }))).toBeNull();
  });

  it('writes deltas as points for percentages and relative change otherwise', () => {
    expect(deltaText(k({ value: 94.2, previous: 91.8, format: 'pct' }))).toBe('+2.4 pts');
    expect(deltaText(k({ value: 88, previous: 100 }))).toBe('-12%');
    expect(deltaText(k({ value: 100, previous: 100 }))).toBe('no change');
    expect(deltaText(k({ value: 3, previous: 0 }))).toBeNull();
    expect(deltaText(k({ value: null }))).toBeNull();
  });

  it('formats values', () => {
    expect(fmtPct(null)).toBe('n/a');
    expect(fmtPct(94.25)).toBe('94.3%');
    expect(fmtHours(2.345)).toBe('2.3 h');
    expect(fmtHours(31.6)).toBe('32 h');
    expect(fmtMinutes(42.4)).toBe('42 min');
    expect(fmtMinutes(95)).toBe('1.6 h');
  });
});

describe('highlights', () => {
  const ASOF = at('2026-12-30 17:30');
  const mk = (day: string, cat: 'vpn' | 'email', resolvedAt?: string) =>
    ticket(
      [
        [`${day} 09:00`, 'created'],
        [`${day} 09:05`, 'responded'],
        ...(resolvedAt ? ([[resolvedAt, 'resolved']] as [string, 'resolved'][]) : []),
      ],
      { category: cat, priority: 'P2' },
    );
  const tickets = [
    ...Array.from({ length: 10 }, (_, i) =>
      mk(
        `2026-09-${String(i + 7).padStart(2, '0')}`,
        'email',
        `2026-09-${String(i + 7).padStart(2, '0')} 10:00`,
      ),
    ),
    ...Array.from({ length: 6 }, (_, i) =>
      mk(
        `2026-10-${String(i + 5).padStart(2, '0')}`,
        'vpn',
        `2026-10-${String(i + 5).padStart(2, '0')} 10:00`,
      ),
    ),
    ...Array.from({ length: 6 }, (_, i) =>
      mk(
        `2026-10-${String(i + 12).padStart(2, '0')}`,
        'vpn',
        `2026-10-${String(i + 13).padStart(2, '0')} 17:00`,
      ),
    ),
  ];
  const facts = allFacts(cal, tickets, ASOF);
  const oct = monthPeriod(2026, 10);
  const prev = previousPeriod(oct);
  const cur = scorecard(cal, facts, oct, ASOF);
  const before = scorecard(cal, facts, prev, ASOF);

  it('builds sentences from the scorecards with the right numbers', () => {
    const lines = highlights({
      cur,
      prev: before,
      categories: byCategory(facts, oct, prev),
      prevLabel: 'September',
    });
    expect(lines[0]).toBe('12 tickets came in, up 20% on September (10).');
    expect(lines[1]).toBe('VPN moved most: 12 tickets against 0 in September.');
    expect(lines.some((l) => l.startsWith('Resolution SLA was met for'))).toBe(true);
    expect(lines.some((l) => l.startsWith('P2 (High) was the weak spot'))).toBe(true);
    expect(lines.some((l) => l.includes('open at the end'))).toBe(true);
    expect(lines.join(' ')).not.toMatch(/\u2014|--/);
  });

  it('says so when nothing came in', () => {
    const empty = scorecard(cal, [], oct, ASOF);
    expect(highlights({ cur: empty, prev: null, categories: [], prevLabel: 'September' })).toEqual([
      'No tickets were logged in this period.',
    ]);
  });

  it('lists ten KPIs with the previous values', () => {
    const list = kpis(cur, before);
    expect(list).toHaveLength(10);
    expect(list.find((x) => x.id === 'created')).toMatchObject({ value: 12, previous: 10 });
    expect(kpis(cur, null).every((x) => x.previous === null)).toBe(true);
  });
});
