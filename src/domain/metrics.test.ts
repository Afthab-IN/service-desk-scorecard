import { describe, expect, it } from 'vitest';
import {
  allFacts,
  backlogAt,
  byCategory,
  departmentDemand,
  heatmap,
  openAt,
  scorecard,
  slaDecision,
  ticketFacts,
  weeklyTrend,
} from './metrics';
import { monthPeriod, previousPeriod, weekPeriod, yearPeriod } from './periods';
import { DAY } from './time';
import { at, cal, ticket } from './fixtures.test-helpers';

const ASOF = at('2026-12-30 17:30');

describe('first contact resolution', () => {
  it('counts only resolved incidents with one contact, no escalation and no reopen', () => {
    const fcr = ticket([
      ['2026-10-14 09:00', 'created'],
      ['2026-10-14 09:10', 'resolved'],
    ]);
    const twoContacts = ticket(
      [
        ['2026-10-14 09:00', 'created'],
        ['2026-10-14 11:00', 'resolved'],
      ],
      { contacts: 2 },
    );
    const escalated = ticket(
      [
        ['2026-10-14 09:00', 'created'],
        ['2026-10-14 11:00', 'resolved'],
      ],
      { escalated: true },
    );
    const reopened = ticket([
      ['2026-10-14 09:00', 'created'],
      ['2026-10-14 09:10', 'resolved'],
      ['2026-10-15 09:00', 'reopened'],
      ['2026-10-15 10:00', 'resolved'],
    ]);
    const request = ticket(
      [
        ['2026-10-14 09:00', 'created'],
        ['2026-10-14 09:10', 'resolved'],
      ],
      { category: 'starter' },
    );
    const open = ticket([['2026-10-14 09:00', 'created']]);
    const facts = allFacts(cal, [fcr, twoContacts, escalated, reopened, request, open], ASOF);
    expect(facts.map((f) => f.fcr)).toEqual([true, false, false, false, null, null]);
    const s = scorecard(cal, facts, monthPeriod(2026, 10), ASOF);
    expect(s.fcr).toEqual({ num: 1, den: 4, pct: 25 });
  });
});

describe('reopen rate', () => {
  it('uses tickets first resolved in the period, even if the reopen lands later', () => {
    const a = ticket([
      ['2026-10-30 09:00', 'created'],
      ['2026-10-30 10:00', 'resolved'],
      ['2026-11-02 09:00', 'reopened'],
      ['2026-11-02 11:00', 'resolved'],
    ]);
    const b = ticket([
      ['2026-10-12 09:00', 'created'],
      ['2026-10-12 10:00', 'resolved'],
    ]);
    const facts = allFacts(cal, [a, b], ASOF);
    expect(scorecard(cal, facts, monthPeriod(2026, 10), ASOF).reopen).toEqual({ num: 1, den: 2, pct: 50 });
    expect(scorecard(cal, facts, monthPeriod(2026, 11), ASOF).reopen.den).toBe(0);
    expect(scorecard(cal, facts, monthPeriod(2026, 11), ASOF).reopen.pct).toBeNull();
  });
});

describe('SLA attainment cohort', () => {
  // P2: resolve within 8 business hours.
  const met = ticket(
    [
      ['2026-10-30 09:00', 'created'],
      ['2026-10-30 09:05', 'responded'],
      ['2026-10-30 12:00', 'resolved'],
    ],
    { priority: 'P2' },
  );
  // Breaches Fri 30 Oct at 17:00, resolved Tue 3 Nov: counts once, in October.
  const lateResolved = ticket(
    [
      ['2026-10-30 09:00', 'created'],
      ['2026-10-30 09:05', 'responded'],
      ['2026-11-03 12:00', 'resolved'],
    ],
    { priority: 'P2' },
  );
  // Still open and past target: counts as a miss in the month it breached.
  const openBreached = ticket(
    [
      ['2026-11-16 09:00', 'created'],
      ['2026-11-16 09:05', 'responded'],
    ],
    { priority: 'P2' },
  );
  // Open and inside target at the snapshot: not decided yet.
  const openFresh = ticket(
    [
      ['2026-12-30 16:00', 'created'],
      ['2026-12-30 16:05', 'responded'],
    ],
    { priority: 'P2' },
  );
  const facts = allFacts(cal, [met, lateResolved, openBreached, openFresh], ASOF);

  it('decides a met ticket when it is resolved and a breached one when it breaches', () => {
    expect(slaDecision(facts[0]!.resolve, facts[0]!.lc.resolved)).toEqual({
      at: at('2026-10-30 12:00'),
      met: true,
    });
    expect(slaDecision(facts[1]!.resolve, facts[1]!.lc.resolved)).toEqual({
      at: at('2026-10-30 17:00'),
      met: false,
    });
    expect(slaDecision(facts[3]!.resolve, facts[3]!.lc.resolved)).toBeNull();
  });

  it('counts open breaches and never counts a ticket twice', () => {
    const oct = scorecard(cal, facts, monthPeriod(2026, 10), ASOF);
    const nov = scorecard(cal, facts, monthPeriod(2026, 11), ASOF);
    const dec = scorecard(cal, facts, monthPeriod(2026, 12), ASOF);
    expect(oct.resolveSla).toEqual({ num: 1, den: 2, pct: 50 });
    expect(nov.resolveSla).toEqual({ num: 0, den: 1, pct: 0 });
    expect(dec.resolveSla.den).toBe(0);
    expect(oct.slaByPriority.P2.den + nov.slaByPriority.P2.den + dec.slaByPriority.P2.den).toBe(3);
    const year = scorecard(cal, facts, yearPeriod(2026), ASOF);
    expect(year.resolveSla.den).toBe(3);
  });
});

describe('response and resolution times', () => {
  it('uses business minutes for response and business hours for resolution, waiting excluded', () => {
    const t = [
      ticket([
        ['2026-10-14 09:00', 'created'],
        ['2026-10-14 09:30', 'responded'],
        ['2026-10-14 10:00', 'waiting'],
        ['2026-10-15 10:00', 'resumed'],
        ['2026-10-15 12:00', 'resolved'],
      ]),
      ticket([
        ['2026-10-14 17:30', 'created'],
        ['2026-10-15 08:10', 'responded'],
        ['2026-10-15 09:00', 'resolved'],
      ]),
    ];
    const s = scorecard(cal, allFacts(cal, t, ASOF), monthPeriod(2026, 10), ASOF);
    expect(s.firstResponse.n).toBe(2);
    expect(s.firstResponse.median).toBeCloseTo(35); // 30 and 40 minutes
    expect(s.timeToResolve.median).toBeCloseTo(2.25); // 3 h and 1.5 h
    expect(s.timeToResolve.p90).toBeCloseTo(2.85);
  });
});

describe('after-hours load and heat map', () => {
  it('classifies by clinic calendar and buckets by Eastern weekday and hour', () => {
    const t = [
      ticket([['2026-10-12 07:45', 'created']]),
      ticket([['2026-10-12 08:15', 'created']]),
      ticket([['2026-10-17 13:00', 'created']]),
      ticket([['2026-10-18 10:00', 'created']]),
    ];
    const facts = allFacts(cal, t, ASOF);
    expect(facts.map((f) => f.afterHours)).toEqual([true, false, true, true]);
    const s = scorecard(cal, facts, monthPeriod(2026, 10), ASOF);
    expect(s.afterHours).toEqual({ num: 3, den: 4, pct: 75 });
    const h = heatmap(facts, monthPeriod(2026, 10));
    expect(h[0]![7]).toBe(1); // Monday 07:00
    expect(h[0]![8]).toBe(1);
    expect(h[5]![13]).toBe(1); // Saturday
    expect(h[6]![10]).toBe(1); // Sunday
  });
});

describe('backlog', () => {
  it('replays reopens and ages open tickets in calendar-day buckets', () => {
    const old = ticket([
      ['2026-11-02 09:00', 'created'],
      ['2026-11-02 09:30', 'responded'],
    ]);
    const waiting = ticket([
      ['2026-12-24 09:00', 'created'],
      ['2026-12-24 09:30', 'waiting'],
    ]);
    const reopenedThenFixed = ticket([
      ['2026-12-01 09:00', 'created'],
      ['2026-12-01 10:00', 'resolved'],
      ['2026-12-03 10:00', 'reopened'],
      ['2026-12-04 10:00', 'resolved'],
    ]);
    const facts = allFacts(cal, [old, waiting, reopenedThenFixed], ASOF);
    expect(openAt(facts[2]!, at('2026-12-02 10:00'))).toBe(false);
    expect(openAt(facts[2]!, at('2026-12-03 12:00'))).toBe(true);
    expect(openAt(facts[2]!, at('2026-12-05 12:00'))).toBe(false);
    expect(openAt(facts[0]!, at('2026-11-02 08:00'))).toBe(false);

    const b = backlogAt(cal, facts, ASOF);
    expect(b.open).toBe(2);
    expect(b.waiting).toBe(1);
    expect(b.breached).toBe(1);
    expect(b.buckets.map((x) => x.count)).toEqual([0, 0, 1, 0, 1]);
    expect(b.oldest[0]!.facts.ticket.id).toBe(old.id);
    expect(b.oldest[0]!.ageMs).toBeGreaterThan(50 * DAY);

    const mid = backlogAt(cal, facts, at('2026-12-03 12:00'));
    expect(mid.open).toBe(2);
  });
});

describe('breakdowns and trend', () => {
  const t = [
    ticket([['2026-10-05 09:00', 'created']], { category: 'vpn', department: 'Billing and Revenue Cycle' }),
    ticket([['2026-10-06 09:00', 'created']], { category: 'vpn', department: 'Billing and Revenue Cycle' }),
    ticket([['2026-10-07 09:00', 'created']], { category: 'email', department: 'HR' }),
    ticket([['2026-09-07 09:00', 'created']], { category: 'email', department: 'HR' }),
  ];
  const facts = allFacts(cal, t, ASOF);
  const oct = monthPeriod(2026, 10);

  it('ranks categories with the previous period alongside', () => {
    const rows = byCategory(facts, oct, previousPeriod(oct));
    expect(rows[0]).toMatchObject({ key: 'vpn', count: 2, previous: 0 });
    expect(rows[1]).toMatchObject({ key: 'email', count: 1, previous: 1 });
    expect(rows[0]!.share).toBeCloseTo(66.67, 1);
  });

  it('works out tickets per head per 30 days', () => {
    const rows = departmentDemand(facts, oct, 31);
    const billing = rows.find((r) => r.department === 'Billing and Revenue Cycle')!;
    expect(billing.count).toBe(2);
    expect(billing.perHeadPer30).toBeCloseTo((2 / 22) * (30 / 31));
    expect(billing.topCategory).toBe('vpn');
    expect(rows[0]!.department).toBe('Billing and Revenue Cycle');
  });

  it('builds weekly points with the backlog at each week end', () => {
    const w = weekPeriod('2026-10-05');
    const [p] = weeklyTrend(facts, [{ monday: '2026-10-05', start: w.start, end: w.end }], ASOF);
    expect(p).toMatchObject({ created: 3, resolved: 0, backlog: 4 });
  });

  it('keeps per-ticket facts consistent with the scorecard', () => {
    const f = ticketFacts(cal, t[0]!, ASOF);
    expect(f.day).toBe('2026-10-05');
    expect(f.weekday).toBe(1);
    expect(f.hour).toBe(9);
  });
});
