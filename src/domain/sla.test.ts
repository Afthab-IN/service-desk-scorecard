import { describe, expect, it } from 'vitest';
import { formatDuration, lifecycle, resolveSla, responseSla } from './sla';
import { HOUR, MINUTE } from './time';
import { at, cal, ticket } from './fixtures.test-helpers';

describe('lifecycle replay', () => {
  it('splits running and paused time and records the first response', () => {
    const t = ticket([
      ['2026-10-14 09:00', 'created'],
      ['2026-10-14 09:20', 'responded'],
      ['2026-10-14 10:00', 'waiting'],
      ['2026-10-15 14:00', 'resumed'],
      ['2026-10-15 15:00', 'resolved'],
    ]);
    const lc = lifecycle(t);
    expect(lc.firstResponse).toBe(at('2026-10-14 09:20'));
    expect(lc.running).toEqual([
      [at('2026-10-14 09:00'), at('2026-10-14 10:00')],
      [at('2026-10-15 14:00'), at('2026-10-15 15:00')],
    ]);
    expect(lc.paused).toEqual([[at('2026-10-14 10:00'), at('2026-10-15 14:00')]]);
    expect(lc.state).toBe('resolved');
  });

  it('stops the clock while resolved and restarts it on reopen', () => {
    const t = ticket([
      ['2026-10-14 09:00', 'created'],
      ['2026-10-14 09:30', 'resolved'],
      ['2026-10-15 11:00', 'reopened'],
      ['2026-10-15 12:00', 'resolved'],
    ]);
    const lc = lifecycle(t);
    expect(lc.reopens).toBe(1);
    expect(lc.firstResolved).toBe(at('2026-10-14 09:30'));
    expect(lc.resolved).toBe(at('2026-10-15 12:00'));
    expect(resolveSla(cal, t, lc, at('2026-12-01 00:00')).elapsedMs).toBe(90 * MINUTE);
  });

  it('ignores events after the evaluation time', () => {
    const t = ticket([
      ['2026-10-14 09:00', 'created'],
      ['2026-10-14 10:00', 'responded'],
      ['2026-10-16 10:00', 'resolved'],
    ]);
    const lc = lifecycle(t, at('2026-10-15 12:00'));
    expect(lc.state).toBe('open');
    expect(lc.resolved).toBeNull();
    expect(lc.running).toEqual([[at('2026-10-14 09:00'), null]]);
  });

  it('treats a request for information as the first response, and a reply from the requester as not', () => {
    const t = ticket([
      ['2026-10-14 09:00', 'created'],
      ['2026-10-14 09:05', 'note', 'requester'],
      ['2026-10-14 09:40', 'waiting'],
    ]);
    expect(lifecycle(t).firstResponse).toBe(at('2026-10-14 09:40'));
  });

  it('pauses until resolution when the desk closes a ticket nobody replied to', () => {
    const t = ticket([
      ['2026-10-14 09:00', 'created'],
      ['2026-10-14 10:00', 'waiting'],
      ['2026-10-19 10:00', 'resolved', 'system'],
    ]);
    const lc = lifecycle(t);
    expect(lc.paused).toEqual([[at('2026-10-14 10:00'), at('2026-10-19 10:00')]]);
    expect(resolveSla(cal, t, lc, at('2026-12-01 00:00')).elapsedMs).toBe(HOUR);
  });
});

describe('resolution SLA on business hours', () => {
  it('meets a P3 target of 30 business hours across a weekend despite 4 calendar days', () => {
    // Thu 09:00 to Tue 09:00 = Thu 9 + Fri 10 + Sat 4 + Mon 10 + Tue 1 = 34 h, minus a 6 h pause = 28 h.
    const t = ticket([
      ['2026-10-15 09:00', 'created'],
      ['2026-10-15 09:10', 'responded'],
      ['2026-10-16 09:00', 'waiting'],
      ['2026-10-16 15:00', 'resumed'],
      ['2026-10-20 09:00', 'resolved'],
    ]);
    const r = resolveSla(cal, t, lifecycle(t), at('2026-12-01 00:00'));
    expect(r.elapsedMs).toBe(28 * HOUR);
    expect(r.state).toBe('met');
    expect(r.breachedAt).toBeNull();
  });

  it('breaches when the same ticket is not paused, and records the instant it crossed', () => {
    const t = ticket([
      ['2026-10-15 09:00', 'created'],
      ['2026-10-15 09:10', 'responded'],
      ['2026-10-20 09:00', 'resolved'],
    ]);
    const r = resolveSla(cal, t, lifecycle(t), at('2026-12-01 00:00'));
    expect(r.elapsedMs).toBe(34 * HOUR);
    expect(r.state).toBe('breached');
    // 30 h after Thu 09:00: Thu 9 + Fri 10 + Sat 4 = 23, then 7 h into Monday.
    expect(r.breachedAt).toBe(at('2026-10-19 15:00'));
  });

  it('shows an open ticket as running with a due time, paused with none, and breached once past', () => {
    const t = ticket(
      [
        ['2026-10-14 09:00', 'created'],
        ['2026-10-14 09:10', 'responded'],
      ],
      { priority: 'P2' },
    );
    const running = resolveSla(cal, t, lifecycle(t, at('2026-10-14 12:00')), at('2026-10-14 12:00'));
    expect(running.state).toBe('running');
    expect(running.dueAt).toBe(at('2026-10-14 17:00'));
    const late = resolveSla(cal, t, lifecycle(t, at('2026-10-15 09:00')), at('2026-10-15 09:00'));
    expect(late.state).toBe('breached');
    expect(late.breachedAt).toBe(at('2026-10-14 17:00'));

    const w = ticket([
      ['2026-10-14 09:00', 'created'],
      ['2026-10-14 10:00', 'waiting'],
    ]);
    const paused = resolveSla(cal, w, lifecycle(w, at('2026-10-20 10:00')), at('2026-10-20 10:00'));
    expect(paused.state).toBe('paused');
    expect(paused.dueAt).toBeNull();
  });

  it('runs P1 on a 24x7 clock, so a night outage counts', () => {
    const t = ticket(
      [
        ['2026-07-21 22:00', 'created'],
        ['2026-07-21 22:08', 'responded', 'ra'],
        ['2026-07-22 03:00', 'resolved', 'ra'],
      ],
      { priority: 'P1' },
    );
    const lc = lifecycle(t);
    const r = resolveSla(cal, t, lc, at('2026-08-01 00:00'));
    expect(r.elapsedMs).toBe(5 * HOUR);
    expect(r.state).toBe('breached');
    expect(r.breachedAt).toBe(at('2026-07-22 02:00'));
    expect(responseSla(cal, t, lc, at('2026-08-01 00:00')).state).toBe('met');
  });

  it('meets the target when elapsed equals it exactly', () => {
    const t = ticket(
      [
        ['2026-10-14 09:00', 'created'],
        ['2026-10-14 17:00', 'resolved'],
      ],
      { priority: 'P2' },
    );
    expect(resolveSla(cal, t, lifecycle(t), at('2026-12-01 00:00')).state).toBe('met');
  });
});

describe('response SLA', () => {
  it('waits for clinic hours on an evening ticket', () => {
    const t = ticket(
      [
        ['2026-10-14 21:00', 'created'],
        ['2026-10-15 08:45', 'responded'],
      ],
      { priority: 'P2' },
    );
    const r = responseSla(cal, t, lifecycle(t), at('2026-12-01 00:00'));
    expect(r.elapsedMs).toBe(45 * MINUTE);
    expect(r.state).toBe('met');
  });

  it('is pending before the target and breached after it with no response', () => {
    const t = ticket([['2026-10-14 09:00', 'created']], { priority: 'P3' });
    expect(responseSla(cal, t, lifecycle(t), at('2026-10-14 12:00')).state).toBe('pending');
    const r = responseSla(cal, t, lifecycle(t), at('2026-10-14 14:00'));
    expect(r.state).toBe('breached');
    expect(r.breachedAt).toBe(at('2026-10-14 13:00'));
  });
});

describe('formatDuration', () => {
  it.each([
    [45 * MINUTE, '45m'],
    [125 * MINUTE, '2h 05m'],
    [50 * HOUR, '50h'],
    [224 * HOUR + 20 * MINUTE, '224h'],
  ])('%d ms is %s', (ms, s) => expect(formatDuration(ms)).toBe(s));
});
