import { addBusinessMs, businessMsBetween, type ClinicCalendar } from './calendar';
import { HOUR, MINUTE } from './time';
import type { Priority, Ticket } from './types';

export type Clock = 'business' | '24x7';

export interface SlaTarget {
  /** Minutes on the clock to the first human response. */
  respond: number;
  /** Minutes on the clock to resolution, with waiting-on-customer time excluded. */
  resolve: number;
  clock: Clock;
}

/**
 * Cedarline's desk SLA. Critical (a clinic cannot see patients) runs on a 24x7 clock because the
 * on-call phone is answered at night; the rest run on clinic business hours.
 */
export const SLA_POLICY: Readonly<Record<Priority, SlaTarget>> = {
  P1: { respond: 15, resolve: 4 * 60, clock: '24x7' },
  P2: { respond: 60, resolve: 8 * 60, clock: 'business' },
  P3: { respond: 4 * 60, resolve: 30 * 60, clock: 'business' },
  P4: { respond: 8 * 60, resolve: 50 * 60, clock: 'business' },
};

export type Interval = [start: number, end: number | null];

export type LifecycleState = 'open' | 'waiting' | 'resolved';

export interface Lifecycle {
  created: number;
  /** First action by someone other than the requester: a response, a note, a request for info or a resolution. */
  firstResponse: number | null;
  firstResolved: number | null;
  /** Final resolution, or null while the ticket is open at the evaluation time. */
  resolved: number | null;
  reopens: number;
  /** Intervals when the resolution clock runs. An open-ended interval has end null. */
  running: Interval[];
  /** Waiting-on-customer intervals, when the clock is paused. */
  paused: Interval[];
  state: LifecycleState;
}

/**
 * Replays the event log up to `asOf`. Events after `asOf` are ignored, so the same ticket can be
 * read as it stood at the end of any past week. The clock stops while the ticket waits on the
 * customer and while it sits resolved (a reopen restarts it).
 */
export function lifecycle(t: Ticket, asOf: number = Number.POSITIVE_INFINITY): Lifecycle {
  const created = t.events[0]?.at ?? 0;
  const lc: Lifecycle = {
    created,
    firstResponse: null,
    firstResolved: null,
    resolved: null,
    reopens: 0,
    running: [],
    paused: [],
    state: 'open',
  };
  let segStart = created;
  for (const e of t.events) {
    if (e.at > asOf) break;
    const byDesk = e.by !== 'requester';
    switch (e.type) {
      case 'created':
        break;
      case 'responded':
      case 'note':
        if (byDesk && lc.firstResponse === null) lc.firstResponse = e.at;
        break;
      case 'waiting':
        if (lc.firstResponse === null) lc.firstResponse = e.at;
        if (lc.state === 'open') {
          lc.running.push([segStart, e.at]);
          lc.state = 'waiting';
          segStart = e.at;
        }
        break;
      case 'resumed':
        if (lc.state === 'waiting') {
          lc.paused.push([segStart, e.at]);
          lc.state = 'open';
          segStart = e.at;
        }
        break;
      case 'resolved':
        if (lc.firstResponse === null) lc.firstResponse = e.at;
        if (lc.state === 'open') lc.running.push([segStart, e.at]);
        else if (lc.state === 'waiting') lc.paused.push([segStart, e.at]);
        if (lc.state !== 'resolved') {
          lc.state = 'resolved';
          lc.resolved = e.at;
          if (lc.firstResolved === null) lc.firstResolved = e.at;
        }
        break;
      case 'reopened':
        if (lc.state === 'resolved') {
          lc.state = 'open';
          lc.resolved = null;
          lc.reopens++;
          segStart = e.at;
        }
        break;
    }
  }
  if (lc.state === 'open') lc.running.push([segStart, null]);
  else if (lc.state === 'waiting') lc.paused.push([segStart, null]);
  return lc;
}

export function clockMs(cal: ClinicCalendar, clock: Clock, a: number, b: number): number {
  if (!(b > a)) return 0;
  return clock === '24x7' ? b - a : businessMsBetween(cal, a, b);
}

function addClock(cal: ClinicCalendar, clock: Clock, start: number, ms: number): number {
  return clock === '24x7' ? start + ms : addBusinessMs(cal, start, ms);
}

/** Clock time across intervals, with open-ended intervals running to `asOf`. */
export function runningMs(cal: ClinicCalendar, clock: Clock, intervals: Interval[], asOf: number): number {
  let total = 0;
  for (const [a, b] of intervals) total += clockMs(cal, clock, a, Math.min(b ?? asOf, asOf));
  return total;
}

export type SlaState = 'met' | 'breached' | 'running' | 'paused' | 'pending';

export interface SlaResult {
  state: SlaState;
  elapsedMs: number;
  targetMs: number;
  /** Instant the target was (or will be, if nothing pauses it) crossed. null while paused. */
  dueAt: number | null;
  breachedAt: number | null;
}

/** First response SLA. The response clock is never paused. */
export function responseSla(cal: ClinicCalendar, t: Ticket, lc: Lifecycle, asOf: number): SlaResult {
  const target = SLA_POLICY[t.priority];
  const targetMs = target.respond * MINUTE;
  const end = lc.firstResponse ?? asOf;
  const elapsedMs = clockMs(cal, target.clock, lc.created, end);
  const dueAt = addClock(cal, target.clock, lc.created, targetMs);
  const breached = elapsedMs > targetMs;
  return {
    state: lc.firstResponse !== null ? (breached ? 'breached' : 'met') : breached ? 'breached' : 'pending',
    elapsedMs,
    targetMs,
    dueAt,
    breachedAt: breached ? dueAt : null,
  };
}

/** Resolution SLA, excluding waiting-on-customer time and time spent resolved before a reopen. */
export function resolveSla(cal: ClinicCalendar, t: Ticket, lc: Lifecycle, asOf: number): SlaResult {
  const target = SLA_POLICY[t.priority];
  const targetMs = target.resolve * MINUTE;
  let remaining = targetMs;
  let elapsedMs = 0;
  let crossing: number | null = null;
  for (const [a, b] of lc.running) {
    const end = Math.min(b ?? asOf, asOf);
    const seg = clockMs(cal, target.clock, a, end);
    if (crossing === null && seg > remaining) crossing = addClock(cal, target.clock, a, remaining);
    remaining -= seg;
    elapsedMs += seg;
  }
  const breached = elapsedMs > targetMs;
  let dueAt: number | null = crossing;
  if (!breached && lc.state === 'open') {
    // The clock is running now, so the target is crossed once the remaining time is spent.
    dueAt = addClock(cal, target.clock, asOf, remaining);
  } else if (!breached) {
    dueAt = null;
  }
  let state: SlaState;
  if (lc.state === 'resolved') state = breached ? 'breached' : 'met';
  else if (breached) state = 'breached';
  else state = lc.state === 'waiting' ? 'paused' : 'running';
  return { state, elapsedMs, targetMs, dueAt, breachedAt: breached ? crossing : null };
}

export function hours(ms: number): number {
  return ms / HOUR;
}

/**
 * "45m", "2h 05m", "50h". Never days: SLA clocks count clinic hours, so a "day" would be ambiguous
 * (24 wall-clock hours or one 10 hour clinic day).
 */
export function formatDuration(ms: number): string {
  const totalMin = Math.round(ms / MINUTE);
  if (totalMin < 60) return `${totalMin}m`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h < 48) return `${h}h ${String(m).padStart(2, '0')}m`;
  return `${h}h`;
}

export function describeTarget(p: Priority): string {
  const t = SLA_POLICY[p];
  const fmt = (min: number) => (min < 60 ? `${min} min` : `${min / 60} h`);
  const clock = t.clock === '24x7' ? 'around the clock' : 'clinic hours';
  return `respond ${fmt(t.respond)}, resolve ${fmt(t.resolve)} (${clock})`;
}

/** Share of tickets the desk aims to resolve inside SLA, per priority. Drawn as the goal line. */
export const ATTAINMENT_GOAL = 90;
