import { describe, expect, it } from 'vitest';
import { generateSeed, AS_OF, DATA_FIRST_DAY, DATA_LAST_DAY, demoCalendar } from './seed';
import { allFacts, scorecard } from '../domain/metrics';
import { monthPeriod, quarterPeriod } from '../domain/periods';
import { recurringIssues } from '../domain/clusters';
import { dayKey, weekdayOf } from '../domain/time';
import { CATEGORY_BY_ID, HEADCOUNT } from '../domain/types';

const seed = generateSeed();
const cal = demoCalendar();
const facts = allFacts(cal, seed.tickets, AS_OF);

describe('demo seed', () => {
  it('is deterministic', () => {
    const again = generateSeed();
    expect(again.tickets).toEqual(seed.tickets);
    expect(again.workLogs).toEqual(seed.workLogs);
  });

  it('has about four thousand well-formed tickets inside the year, all before the snapshot', () => {
    expect(seed.tickets.length).toBeGreaterThan(3600);
    expect(seed.tickets.length).toBeLessThan(4600);
    expect(new Set(seed.tickets.map((t) => t.id)).size).toBe(seed.tickets.length);
    for (const t of seed.tickets) {
      expect(t.events[0]!.type).toBe('created');
      const times = t.events.map((e) => e.at);
      expect([...times].sort((a, b) => a - b)).toEqual(times);
      expect(times[times.length - 1]!).toBeLessThanOrEqual(AS_OF);
      expect(dayKey(times[0]!) >= DATA_FIRST_DAY && dayKey(times[0]!) <= DATA_LAST_DAY).toBe(true);
    }
  });

  it('has a staff roster of 162 matching the headcount', () => {
    expect(seed.roster).toHaveLength(162);
    for (const [dept, n] of Object.entries(HEADCOUNT))
      expect(seed.roster.filter((s) => s.department === dept)).toHaveLength(n);
  });

  it('spikes on Mondays', () => {
    const per = new Map<number, number>();
    for (const f of facts) per.set(f.weekday, (per.get(f.weekday) ?? 0) + 1);
    expect(per.get(1)!).toBeGreaterThan(per.get(3)! * 1.2);
    expect(per.get(5)!).toBeLessThan(per.get(3)!);
  });

  it('puts billing pressure on the last business days of the month', () => {
    const billing = facts.filter(
      (f) => f.ticket.department === 'Billing and Revenue Cycle' && f.ticket.category === 'ehr',
    );
    const lateMonth = billing.filter((f) => Number(f.day.slice(8)) >= 26).length;
    const early = billing.filter((f) => Number(f.day.slice(8)) >= 6 && Number(f.day.slice(8)) <= 10).length;
    expect(lateMonth).toBeGreaterThan(early * 1.3);
  });

  it('brings new starter waves in January, June and September', () => {
    const starters = (m: number) =>
      facts.filter((f) => f.ticket.category === 'starter' && Number(f.day.slice(5, 7)) === m).length;
    expect(starters(6)).toBeGreaterThan(starters(4) * 2);
    expect(starters(9)).toBeGreaterThan(starters(11) * 2);
  });

  it('has a believable after-hours share', () => {
    const share = facts.filter((f) => f.afterHours).length / facts.length;
    expect(share).toBeGreaterThan(0.09);
    expect(share).toBeLessThan(0.18);
  });

  it('shows a desk that improves over the year', () => {
    const q1 = scorecard(cal, facts, quarterPeriod(2026, 1), AS_OF);
    const q4 = scorecard(cal, facts, quarterPeriod(2026, 4), AS_OF);
    expect(q4.resolveSla.pct!).toBeGreaterThan(q1.resolveSla.pct! + 4);
    expect(q4.fcr.pct!).toBeGreaterThan(q1.fcr.pct! + 6);
    expect(q4.reopen.pct!).toBeLessThan(q1.reopen.pct!);
    expect(q4.timeToResolve.median!).toBeLessThan(q1.timeToResolve.median!);
  });

  it('cuts MFA tickets after self-service reset goes live on 3 August', () => {
    const mfa = (m: number) =>
      facts.filter((f) => f.ticket.category === 'mfa' && Number(f.day.slice(5, 7)) === m).length;
    expect(mfa(10) + mfa(11)).toBeLessThan((mfa(4) + mfa(5)) * 0.6);
  });

  it('has the ChartWell outage as a cluster of critical tickets on 21 July', () => {
    const outage = facts.filter((f) => f.day === '2026-07-21' && f.ticket.priority === 'P1');
    expect(outage.length).toBeGreaterThanOrEqual(2);
    expect(scorecard(cal, facts, monthPeriod(2026, 7), AS_OF).slaByPriority.P1.den).toBeGreaterThan(0);
  });

  it('only gives first contact resolution to incidents', () => {
    for (const f of facts) if (CATEGORY_BY_ID[f.ticket.category].type === 'request') expect(f.fcr).toBeNull();
  });

  it('leaves an open backlog at the snapshot with some long-running cases', () => {
    const s = scorecard(cal, facts, monthPeriod(2026, 12), AS_OF);
    expect(s.backlog.open).toBeGreaterThan(3);
    expect(s.backlog.buckets[4]!.count).toBeGreaterThan(0);
  });

  it('writes a work log for every person on every weekday the clinics are open', () => {
    const days = new Set(seed.workLogs.map((l) => l.day));
    expect(days.has('2026-10-14')).toBe(true);
    expect(days.has('2026-11-26')).toBe(false);
    expect([...days].every((d) => weekdayOf(d) >= 1 && weekdayOf(d) <= 5)).toBe(true);
    expect(seed.workLogs.filter((l) => l.day === '2026-10-14')).toHaveLength(3);
  });

  it('lets the clustering recover the planted recurring issues', () => {
    const issues = recurringIssues(seed.tickets, 364);
    // Purity: each cluster of 20 or more is dominated by one planted issue.
    for (const c of issues.filter((i) => i.count >= 20)) {
      const counts = new Map<string, number>();
      for (const id of c.ticketIds) counts.set(seed.issueOf[id]!, (counts.get(seed.issueOf[id]!) ?? 0) + 1);
      const top = Math.max(...counts.values());
      expect(top / c.count, c.label).toBeGreaterThanOrEqual(0.9);
    }
    // Recall: the biggest planted issues land mostly in a single cluster.
    for (const key of ['scan-chart', 'print-queue', 'ehr-lock', 'mfa-phone', 'label-printer']) {
      const ids = Object.entries(seed.issueOf)
        .filter(([, k]) => k === key)
        .map(([id]) => id);
      const best = Math.max(
        ...issues.map((c) => c.ticketIds.filter((id) => seed.issueOf[id] === key).length),
      );
      expect(best / ids.length, key).toBeGreaterThanOrEqual(0.8);
    }
  });
});
