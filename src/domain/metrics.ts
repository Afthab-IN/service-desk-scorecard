import { businessMsBetween, isAfterHours, type ClinicCalendar } from './calendar';
import type { Period } from './periods';
import { lifecycle, resolveSla, responseSla, type Lifecycle, type SlaResult } from './sla';
import { median, pct, percentile } from './stats';
import { DAY, HOUR, MINUTE, localParts } from './time';
import {
  CATEGORIES,
  CATEGORY_BY_ID,
  DEPARTMENTS,
  HEADCOUNT,
  PRIORITIES,
  type CategoryId,
  type Channel,
  type Department,
  type Priority,
  type Ticket,
} from './types';

/** Everything the metrics need about one ticket, computed once at the snapshot time. */
export interface TicketFacts {
  ticket: Ticket;
  lc: Lifecycle;
  created: number;
  day: string;
  weekday: number;
  hour: number;
  afterHours: boolean;
  /** Business milliseconds from creation to first response. */
  responseBm: number | null;
  /** Business milliseconds the resolution clock ran (waiting excluded), for resolved tickets. */
  resolveBm: number | null;
  reopened: boolean;
  /** First contact resolution, or null when it does not apply (requests, unresolved tickets). */
  fcr: boolean | null;
  response: SlaResult;
  resolve: SlaResult;
}

export function ticketFacts(cal: ClinicCalendar, t: Ticket, asOf: number): TicketFacts {
  const lc = lifecycle(t, asOf);
  const created = lc.created;
  const parts = localParts(created);
  const resolveBm =
    lc.state === 'resolved'
      ? lc.running.reduce((s, [a, b]) => s + businessMsBetween(cal, a, b ?? asOf), 0)
      : null;
  const reopened = lc.reopens > 0;
  const incident = CATEGORY_BY_ID[t.category].type === 'incident';
  return {
    ticket: t,
    lc,
    created,
    day: parts.key,
    weekday: parts.weekday,
    hour: parts.hour,
    afterHours: isAfterHours(cal, created),
    responseBm: lc.firstResponse === null ? null : businessMsBetween(cal, created, lc.firstResponse),
    resolveBm,
    reopened,
    fcr: incident && lc.state === 'resolved' ? t.contacts <= 1 && !t.escalated && !reopened : null,
    response: responseSla(cal, t, lc, asOf),
    resolve: resolveSla(cal, t, lc, asOf),
  };
}

export function allFacts(cal: ClinicCalendar, tickets: readonly Ticket[], asOf: number): TicketFacts[] {
  return tickets.map((t) => ticketFacts(cal, t, asOf));
}

export interface Rate {
  num: number;
  den: number;
  pct: number | null;
}

function rate(num: number, den: number): Rate {
  return { num, den, pct: pct(num, den) };
}

export interface Spread {
  n: number;
  median: number | null;
  p90: number | null;
}

function spread(values: number[]): Spread {
  values.sort((a, b) => a - b);
  return { n: values.length, median: percentile(values, 50), p90: percentile(values, 90) };
}

const inPeriod = (t: number | null, p: Period) => t !== null && t >= p.start && t < p.end;

/**
 * When a ticket's SLA outcome is decided: a met target is decided when it is met (the response or
 * the final resolution); a breached one is decided the moment it breaches, whether or not the
 * ticket has been closed since. Open tickets that have not breached are not decided yet.
 * Each ticket therefore lands in exactly one period's attainment figure, and open breaches count.
 */
export function slaDecision(r: SlaResult, metAt: number | null): { at: number; met: boolean } | null {
  if (r.state === 'met' && metAt !== null) return { at: metAt, met: true };
  if (r.state === 'breached' && r.breachedAt !== null) return { at: r.breachedAt, met: false };
  return null;
}

export interface BacklogTicket {
  facts: TicketFacts;
  waiting: boolean;
  ageMs: number;
  /** Business hours since creation. */
  ageBusinessH: number;
  breached: boolean;
}

export const AGE_BUCKETS = [
  { label: 'Under 1 day', maxDays: 1 },
  { label: '1 to 3 days', maxDays: 3 },
  { label: '3 to 7 days', maxDays: 7 },
  { label: '7 to 14 days', maxDays: 14 },
  { label: 'Over 14 days', maxDays: Number.POSITIVE_INFINITY },
] as const;

export interface Backlog {
  at: number;
  open: number;
  waiting: number;
  breached: number;
  buckets: { label: string; count: number }[];
  medianAgeDays: number | null;
  oldest: BacklogTicket[];
}

/** Whether a ticket was open (or waiting) at instant t. Replays only when a reopen could matter. */
export function openAt(f: TicketFacts, t: number): boolean {
  if (f.created >= t) return false;
  if (!f.reopened) return f.lc.resolved === null || f.lc.resolved >= t;
  return lifecycle(f.ticket, t).state !== 'resolved';
}

/** Open tickets at an instant, aged in calendar days (buckets) and business hours. */
export function backlogAt(cal: ClinicCalendar, facts: readonly TicketFacts[], at: number, top = 8): Backlog {
  const items: BacklogTicket[] = [];
  for (const f of facts) {
    if (!openAt(f, at)) continue;
    const lc = lifecycle(f.ticket, at);
    items.push({
      facts: f,
      waiting: lc.state === 'waiting',
      ageMs: at - f.created,
      ageBusinessH: businessMsBetween(cal, f.created, at) / HOUR,
      breached: resolveSla(cal, f.ticket, lc, at).state === 'breached',
    });
  }
  const buckets = AGE_BUCKETS.map((b) => ({ label: b.label, count: 0 }));
  for (const it of items) {
    const days = it.ageMs / DAY;
    const i = AGE_BUCKETS.findIndex((b) => days < b.maxDays);
    buckets[i]!.count++;
  }
  items.sort((a, b) => b.ageMs - a.ageMs || a.facts.ticket.id.localeCompare(b.facts.ticket.id));
  return {
    at,
    open: items.length,
    waiting: items.filter((i) => i.waiting).length,
    breached: items.filter((i) => i.breached).length,
    buckets,
    medianAgeDays: median(items.map((i) => i.ageMs / DAY)),
    oldest: items.slice(0, top),
  };
}

export interface Scorecard {
  created: number;
  resolved: number;
  resolveSla: Rate;
  responseSla: Rate;
  slaByPriority: Record<Priority, Rate>;
  /** Business minutes. */
  firstResponse: Spread;
  /** Business hours, waiting excluded. */
  timeToResolve: Spread;
  fcr: Rate;
  reopen: Rate;
  afterHours: Rate;
  backlog: Backlog;
}

export function scorecard(
  cal: ClinicCalendar,
  facts: readonly TicketFacts[],
  p: Period,
  asOf: number,
): Scorecard {
  let created = 0;
  let resolved = 0;
  let afterHours = 0;
  const responseTimes: number[] = [];
  const resolveTimes: number[] = [];
  let resMet = 0;
  let resDecided = 0;
  let rspMet = 0;
  let rspDecided = 0;
  const byP = Object.fromEntries(PRIORITIES.map((k) => [k, { met: 0, n: 0 }])) as Record<
    Priority,
    { met: number; n: number }
  >;
  let fcrYes = 0;
  let fcrN = 0;
  let reopenYes = 0;
  let reopenN = 0;

  for (const f of facts) {
    if (inPeriod(f.created, p)) {
      created++;
      if (f.afterHours) afterHours++;
      if (f.responseBm !== null) responseTimes.push(f.responseBm / MINUTE);
    }
    if (f.lc.state === 'resolved' && inPeriod(f.lc.resolved, p)) {
      resolved++;
      if (f.resolveBm !== null) resolveTimes.push(f.resolveBm / HOUR);
      if (f.fcr !== null) {
        fcrN++;
        if (f.fcr) fcrYes++;
      }
    }
    if (inPeriod(f.lc.firstResolved, p)) {
      reopenN++;
      if (f.reopened) reopenYes++;
    }
    const rd = slaDecision(f.resolve, f.lc.resolved);
    if (rd && inPeriod(rd.at, p)) {
      resDecided++;
      byP[f.ticket.priority].n++;
      if (rd.met) {
        resMet++;
        byP[f.ticket.priority].met++;
      }
    }
    const sd = slaDecision(f.response, f.lc.firstResponse);
    if (sd && inPeriod(sd.at, p)) {
      rspDecided++;
      if (sd.met) rspMet++;
    }
  }

  return {
    created,
    resolved,
    resolveSla: rate(resMet, resDecided),
    responseSla: rate(rspMet, rspDecided),
    slaByPriority: Object.fromEntries(PRIORITIES.map((k) => [k, rate(byP[k].met, byP[k].n)])) as Record<
      Priority,
      Rate
    >,
    firstResponse: spread(responseTimes),
    timeToResolve: spread(resolveTimes),
    fcr: rate(fcrYes, fcrN),
    reopen: rate(reopenYes, reopenN),
    afterHours: rate(afterHours, created),
    backlog: backlogAt(cal, facts, Math.min(p.end, asOf)),
  };
}

/** Created tickets by Eastern weekday (rows, Monday first) and hour (columns). */
export function heatmap(facts: readonly TicketFacts[], p: Period): number[][] {
  const grid = Array.from({ length: 7 }, () => new Array<number>(24).fill(0));
  for (const f of facts) {
    if (!inPeriod(f.created, p)) continue;
    const row = (f.weekday + 6) % 7;
    grid[row]![f.hour]!++;
  }
  return grid;
}

export interface WeekPoint {
  monday: string;
  created: number;
  resolved: number;
  slaPct: number | null;
  medianResolveH: number | null;
  backlog: number;
  afterHoursPct: number | null;
}

/** Weekly series. `weeks` are Monday day keys; each week runs Monday 00:00 to the next Monday. */
export function weeklyTrend(
  facts: readonly TicketFacts[],
  weeks: readonly { monday: string; start: number; end: number }[],
  asOf: number,
): WeekPoint[] {
  return weeks.map((w) => {
    const p = { start: w.start, end: w.end } as Period;
    let created = 0;
    let after = 0;
    let resolved = 0;
    const times: number[] = [];
    let met = 0;
    let decided = 0;
    let backlog = 0;
    const at = Math.min(w.end, asOf);
    for (const f of facts) {
      if (inPeriod(f.created, p)) {
        created++;
        if (f.afterHours) after++;
      }
      if (f.lc.state === 'resolved' && inPeriod(f.lc.resolved, p)) {
        resolved++;
        if (f.resolveBm !== null) times.push(f.resolveBm / HOUR);
      }
      const d = slaDecision(f.resolve, f.lc.resolved);
      if (d && inPeriod(d.at, p)) {
        decided++;
        if (d.met) met++;
      }
      if (openAt(f, at)) backlog++;
    }
    return {
      monday: w.monday,
      created,
      resolved,
      slaPct: pct(met, decided),
      medianResolveH: median(times),
      backlog,
      afterHoursPct: pct(after, created),
    };
  });
}

export interface Breakdown<K extends string> {
  key: K;
  label: string;
  count: number;
  share: number;
  previous: number;
  medianResolveH: number | null;
  slaPct: number | null;
}

function breakdown<K extends string>(
  facts: readonly TicketFacts[],
  p: Period,
  prev: Period,
  keys: readonly { key: K; label: string }[],
  keyOf: (t: Ticket) => K,
): Breakdown<K>[] {
  const acc = new Map<
    K,
    { count: number; previous: number; times: number[]; met: number; decided: number }
  >();
  for (const k of keys) acc.set(k.key, { count: 0, previous: 0, times: [], met: 0, decided: 0 });
  let total = 0;
  for (const f of facts) {
    const a = acc.get(keyOf(f.ticket));
    if (!a) continue;
    if (inPeriod(f.created, p)) {
      a.count++;
      total++;
    }
    if (inPeriod(f.created, prev)) a.previous++;
    if (f.lc.state === 'resolved' && inPeriod(f.lc.resolved, p) && f.resolveBm !== null)
      a.times.push(f.resolveBm / HOUR);
    const d = slaDecision(f.resolve, f.lc.resolved);
    if (d && inPeriod(d.at, p)) {
      a.decided++;
      if (d.met) a.met++;
    }
  }
  return keys
    .map((k) => {
      const a = acc.get(k.key)!;
      return {
        key: k.key,
        label: k.label,
        count: a.count,
        share: total ? (a.count / total) * 100 : 0,
        previous: a.previous,
        medianResolveH: median(a.times),
        slaPct: pct(a.met, a.decided),
      };
    })
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

export function byCategory(facts: readonly TicketFacts[], p: Period, prev: Period): Breakdown<CategoryId>[] {
  return breakdown(
    facts,
    p,
    prev,
    CATEGORIES.map((c) => ({ key: c.id, label: c.label })),
    (t) => t.category,
  );
}

export function byChannel(
  facts: readonly TicketFacts[],
  p: Period,
  prev: Period,
  channels: readonly { id: Channel; label: string }[],
): Breakdown<Channel>[] {
  return breakdown(
    facts,
    p,
    prev,
    channels.map((c) => ({ key: c.id, label: c.label })),
    (t) => t.channel,
  );
}

export interface DepartmentDemand {
  department: Department;
  headcount: number;
  count: number;
  /** Tickets per person per 30 days. */
  perHeadPer30: number;
  afterHoursPct: number | null;
  topCategory: CategoryId | null;
  topCategoryCount: number;
}

export function departmentDemand(facts: readonly TicketFacts[], p: Period, days: number): DepartmentDemand[] {
  return DEPARTMENTS.map((d) => {
    let count = 0;
    let after = 0;
    const cats = new Map<CategoryId, number>();
    for (const f of facts) {
      if (f.ticket.department !== d || !inPeriod(f.created, p)) continue;
      count++;
      if (f.afterHours) after++;
      cats.set(f.ticket.category, (cats.get(f.ticket.category) ?? 0) + 1);
    }
    let top: CategoryId | null = null;
    let topN = 0;
    for (const c of CATEGORIES) {
      const n = cats.get(c.id) ?? 0;
      if (n > topN) {
        top = c.id;
        topN = n;
      }
    }
    const headcount = HEADCOUNT[d];
    return {
      department: d,
      headcount,
      count,
      perHeadPer30: days > 0 ? (count / headcount) * (30 / days) : 0,
      afterHoursPct: pct(after, count),
      topCategory: top,
      topCategoryCount: topN,
    };
  }).sort((a, b) => b.count - a.count);
}

/** Tickets created per Eastern day key. */
export function createdByDay(facts: readonly TicketFacts[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const f of facts) m.set(f.day, (m.get(f.day) ?? 0) + 1);
  return m;
}
