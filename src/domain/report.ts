import type { Breakdown, Scorecard } from './metrics';
import { PRIORITY_LABEL, PRIORITIES, type CategoryId } from './types';

export type KpiFormat = 'count' | 'pct' | 'hours' | 'minutes';

export interface Kpi {
  id: string;
  label: string;
  value: number | null;
  previous: number | null;
  format: KpiFormat;
  /** Which direction is good. */
  better: 'up' | 'down';
}

export function fmtNumber(n: number): string {
  return Math.round(n).toLocaleString('en-US');
}

export function fmtPct(n: number | null, digits = 1): string {
  return n === null ? 'n/a' : `${n.toFixed(digits)}%`;
}

export function fmtHours(h: number | null): string {
  if (h === null) return 'n/a';
  return h < 10 ? `${h.toFixed(1)} h` : `${Math.round(h)} h`;
}

export function fmtMinutes(m: number | null): string {
  if (m === null) return 'n/a';
  return m < 60 ? `${Math.round(m)} min` : `${(m / 60).toFixed(1)} h`;
}

export function fmtValue(v: number | null, f: KpiFormat): string {
  if (v === null) return 'n/a';
  switch (f) {
    case 'count':
      return fmtNumber(v);
    case 'pct':
      return fmtPct(v);
    case 'hours':
      return fmtHours(v);
    case 'minutes':
      return fmtMinutes(v);
  }
}

export function kpis(cur: Scorecard, prev: Scorecard | null): Kpi[] {
  const k = (
    id: string,
    label: string,
    pick: (s: Scorecard) => number | null,
    format: KpiFormat,
    better: 'up' | 'down',
  ): Kpi => ({ id, label, value: pick(cur), previous: prev ? pick(prev) : null, format, better });
  return [
    k('created', 'Tickets', (s) => s.created, 'count', 'down'),
    k('sla', 'Resolution SLA met', (s) => s.resolveSla.pct, 'pct', 'up'),
    k('response-sla', 'Response SLA met', (s) => s.responseSla.pct, 'pct', 'up'),
    k('first-response', 'Median first response', (s) => s.firstResponse.median, 'minutes', 'down'),
    k('ttr-median', 'Median time to resolve', (s) => s.timeToResolve.median, 'hours', 'down'),
    k('ttr-p90', '90th percentile to resolve', (s) => s.timeToResolve.p90, 'hours', 'down'),
    k('fcr', 'First contact resolution', (s) => s.fcr.pct, 'pct', 'up'),
    k('reopen', 'Reopen rate', (s) => s.reopen.pct, 'pct', 'down'),
    k('backlog', 'Open at period end', (s) => s.backlog.open, 'count', 'down'),
    k('after-hours', 'Arrived after hours', (s) => s.afterHours.pct, 'pct', 'down'),
  ];
}

export type Verdict = 'better' | 'worse' | 'flat';

/**
 * Whether a KPI improved. Percentages move by percentage points (half a point or less is flat);
 * counts and times move by relative change (3% or less is flat).
 */
export function verdict(k: Kpi): Verdict | null {
  if (k.value === null || k.previous === null) return null;
  const diff = k.value - k.previous;
  const flat =
    k.format === 'pct'
      ? Math.abs(diff) <= 0.5
      : k.previous === 0
        ? diff === 0
        : Math.abs(diff / k.previous) <= 0.03;
  if (flat) return 'flat';
  const up = diff > 0;
  return up === (k.better === 'up') ? 'better' : 'worse';
}

/** "+2.4 pts", "-12%", "no change". Null when there is nothing to compare. */
export function deltaText(k: Kpi): string | null {
  if (k.value === null || k.previous === null) return null;
  const diff = k.value - k.previous;
  if (k.format === 'pct') {
    if (Math.abs(diff) < 0.05) return 'no change';
    return `${diff > 0 ? '+' : '-'}${Math.abs(diff).toFixed(1)} pts`;
  }
  if (k.previous === 0) return diff === 0 ? 'no change' : null;
  const rel = (diff / k.previous) * 100;
  if (Math.abs(rel) < 0.5) return 'no change';
  return `${rel > 0 ? '+' : '-'}${Math.abs(rel).toFixed(0)}%`;
}

export interface HighlightInput {
  cur: Scorecard;
  prev: Scorecard | null;
  categories: readonly Breakdown<CategoryId>[];
  prevLabel: string;
}

/** Plain sentences for the top of a leadership report. Every number comes from the scorecards. */
export function highlights({ cur, prev, categories, prevLabel }: HighlightInput): string[] {
  const out: string[] = [];
  if (cur.created === 0) return ['No tickets were logged in this period.'];

  if (prev && prev.created > 0) {
    const rel = ((cur.created - prev.created) / prev.created) * 100;
    if (Math.abs(rel) < 2)
      out.push(
        `${fmtNumber(cur.created)} tickets came in, about the same as ${prevLabel} (${fmtNumber(prev.created)}).`,
      );
    else
      out.push(
        `${fmtNumber(cur.created)} tickets came in, ${rel > 0 ? 'up' : 'down'} ${Math.abs(rel).toFixed(0)}% on ${prevLabel} (${fmtNumber(prev.created)}).`,
      );
    const mover = [...categories]
      .filter((c) => Math.abs(c.count - c.previous) >= 5)
      .sort(
        (a, b) =>
          Math.abs(b.count - b.previous) - Math.abs(a.count - a.previous) || a.label.localeCompare(b.label),
      )[0];
    if (mover)
      out.push(
        `${mover.label} moved most: ${fmtNumber(mover.count)} tickets against ${fmtNumber(mover.previous)} in ${prevLabel}.`,
      );
  } else {
    out.push(`${fmtNumber(cur.created)} tickets came in.`);
  }

  if (cur.resolveSla.pct !== null) {
    let s = `Resolution SLA was met for ${fmtPct(cur.resolveSla.pct)} of tickets`;
    if (prev && prev.resolveSla.pct !== null) s += ` (${prevLabel}: ${fmtPct(prev.resolveSla.pct)})`;
    out.push(`${s}.`);
    const weak = PRIORITIES.map((p) => ({ p, r: cur.slaByPriority[p] }))
      .filter((x) => x.r.den >= 5 && x.r.pct !== null && x.r.pct < 90)
      .sort((a, b) => a.r.pct! - b.r.pct!)[0];
    if (weak)
      out.push(
        `${weak.p} (${PRIORITY_LABEL[weak.p]}) was the weak spot at ${fmtPct(weak.r.pct)}, ${weak.r.den - weak.r.num} of ${weak.r.den} missed.`,
      );
  }

  if (cur.timeToResolve.median !== null && cur.timeToResolve.p90 !== null)
    out.push(
      `Median time to resolve was ${fmtHours(cur.timeToResolve.median)} of clinic time; 90% were resolved within ${fmtHours(cur.timeToResolve.p90)}.`,
    );

  if (cur.fcr.pct !== null)
    out.push(
      `${fmtPct(cur.fcr.pct)} of incidents were fixed on first contact${cur.reopen.pct !== null ? ` and ${fmtPct(cur.reopen.pct)} of resolved tickets were reopened` : ''}.`,
    );

  const b = cur.backlog;
  out.push(
    `${fmtNumber(b.open)} ${b.open === 1 ? 'ticket was' : 'tickets were'} open at the end: ${b.breached} past SLA and ${b.waiting} waiting on the requester.`,
  );

  if (cur.afterHours.pct !== null) out.push(`${fmtPct(cur.afterHours.pct)} arrived outside clinic hours.`);
  return out;
}
