import { useId, useMemo, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { CLINIC_HOURS } from '../domain/calendar';
import type { WeekPoint } from '../domain/metrics';
import { fmtHours, fmtNumber, fmtPct } from '../domain/report';
import { longDay, mondayOf, monthName } from '../domain/time';
import type { Annotation } from '../domain/types';

export type TrendMetric = 'created' | 'slaPct' | 'medianResolveH' | 'backlog' | 'afterHoursPct';

export const TREND_METRICS: Record<
  TrendMetric,
  { label: string; kind: 'bar' | 'line'; fmt: (n: number | null) => string }
> = {
  created: { label: 'Tickets created', kind: 'bar', fmt: (n) => (n === null ? 'n/a' : fmtNumber(n)) },
  slaPct: { label: 'Resolution SLA met', kind: 'line', fmt: (n) => fmtPct(n) },
  medianResolveH: { label: 'Median time to resolve', kind: 'line', fmt: (n) => fmtHours(n) },
  backlog: { label: 'Open at week end', kind: 'bar', fmt: (n) => (n === null ? 'n/a' : fmtNumber(n)) },
  afterHoursPct: { label: 'Arrived after hours', kind: 'line', fmt: (n) => fmtPct(n) },
};

const VW = 1000;

function niceMax(v: number): number {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

/**
 * Weekly trend: bars for counts, a line for rates. An optional second series draws as a line on its
 * own scale (right axis). Annotations sit on the week they happened, numbered to match the list.
 */
export function TrendChart({
  points,
  primary,
  secondary,
  annotations = [],
  highlight,
  goal,
  height = 300,
  testId,
}: {
  points: WeekPoint[];
  primary: TrendMetric;
  secondary?: TrendMetric;
  annotations?: Annotation[];
  highlight?: { firstDay: string; lastDay: string };
  goal?: number;
  height?: number;
  testId?: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const tipId = useId();
  const m = { l: 46, r: secondary ? 46 : 14, t: 34, b: 30 };
  const iw = VW - m.l - m.r;
  const ih = height - m.t - m.b;
  const n = points.length;
  const step = n > 0 ? iw / n : iw;
  const x = (i: number) => m.l + i * step + step / 2;

  const scale = (key: TrendMetric) => {
    const vals = points.map((p) => p[key]).filter((v): v is number => v !== null);
    if (key === 'slaPct') {
      const lo = Math.min(70, Math.floor((Math.min(...vals, 100) - 2) / 10) * 10);
      return { lo, hi: 100 };
    }
    if (key === 'afterHoursPct') return { lo: 0, hi: niceMax(Math.max(...vals, 10)) };
    return { lo: 0, hi: niceMax(Math.max(...vals, 1)) };
  };
  const ps = scale(primary);
  const ss = secondary ? scale(secondary) : null;
  const y = (v: number, s: { lo: number; hi: number }) => m.t + ih - ((v - s.lo) / (s.hi - s.lo)) * ih;

  const linePath = (key: TrendMetric, s: { lo: number; hi: number }) => {
    let d = '';
    let pen = false;
    points.forEach((p, i) => {
      const v = p[key];
      if (v === null) {
        pen = false;
        return;
      }
      d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v, s).toFixed(1)}`;
      pen = true;
    });
    return d;
  };

  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => ps.lo + f * (ps.hi - ps.lo));
  const monthTicks = points
    .map((p, i) => ({ i, m: Number(p.monday.slice(5, 7)), d: Number(p.monday.slice(8, 10)) }))
    .filter((t, k, arr) => (k === 0 ? t.d <= 7 && Number(arr[1]?.m) === t.m : t.m !== arr[k - 1]!.m));

  const weekIndex = new Map(points.map((p, i) => [p.monday, i]));
  const anns = annotations
    .map((a, k) => ({ a, k: k + 1, i: weekIndex.get(mondayOf(a.day)) }))
    .filter((a): a is { a: Annotation; k: number; i: number } => a.i !== undefined);

  const band = highlight
    ? (() => {
        const idx = points
          .map((p, i) => ({ p, i }))
          .filter(({ p }) => p.monday <= highlight.lastDay && p.monday >= mondayOf(highlight.firstDay));
        if (idx.length === 0) return null;
        return { x0: m.l + idx[0]!.i * step, x1: m.l + (idx[idx.length - 1]!.i + 1) * step };
      })()
    : null;

  const fmtP = TREND_METRICS[primary];
  const onMove = (e: PointerEvent<SVGRectElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const fx = ((e.clientX - box.left) / box.width) * iw;
    setHover(Math.max(0, Math.min(n - 1, Math.floor(fx / step))));
  };
  const onKey = (e: KeyboardEvent<SVGSVGElement>) => {
    if (e.key === 'ArrowRight') setHover((h) => Math.min(n - 1, (h ?? -1) + 1));
    else if (e.key === 'ArrowLeft') setHover((h) => Math.max(0, (h ?? n) - 1));
    else if (e.key === 'Home') setHover(0);
    else if (e.key === 'End') setHover(n - 1);
    else return;
    e.preventDefault();
  };
  const hp = hover !== null ? points[hover] : null;

  return (
    <div data-testid={testId}>
      <svg
        className="chart"
        viewBox={`0 0 ${VW} ${height}`}
        role="img"
        aria-label={`${fmtP.label} by week${secondary ? ` with ${TREND_METRICS[secondary].label}` : ''}. Use the left and right arrow keys to read each week.`}
        aria-describedby={tipId}
        tabIndex={0}
        onKeyDown={onKey}
        onBlur={() => setHover(null)}
      >
        {band && <rect className="band" x={band.x0} y={m.t} width={band.x1 - band.x0} height={ih} />}
        <g className="grid">
          {ticks.map((t) => (
            <line key={t} x1={m.l} x2={VW - m.r} y1={y(t, ps)} y2={y(t, ps)} />
          ))}
        </g>
        {ticks.map((t) => (
          <text key={t} x={m.l - 8} y={y(t, ps) + 4} textAnchor="end">
            {primary === 'slaPct' || primary === 'afterHoursPct' ? `${Math.round(t)}%` : Math.round(t)}
          </text>
        ))}
        {ss &&
          [0, 0.5, 1].map((f) => {
            const t = ss.lo + f * (ss.hi - ss.lo);
            return (
              <text key={f} x={VW - m.r + 8} y={y(t, ss) + 4}>
                {secondary === 'slaPct' || secondary === 'afterHoursPct'
                  ? `${Math.round(t)}%`
                  : Math.round(t)}
              </text>
            );
          })}
        {monthTicks.map((t) => (
          <text key={t.i} x={m.l + t.i * step} y={height - 8}>
            {monthName(t.m - 1)}
          </text>
        ))}
        {fmtP.kind === 'bar' ? (
          points.map((p, i) => {
            const v = p[primary] ?? 0;
            const inBand = band && m.l + i * step >= band.x0 && m.l + i * step < band.x1;
            return (
              <rect
                key={p.monday}
                className={`bar ${inBand ? 'in' : ''} ${hover === i ? 'hover' : ''}`}
                x={m.l + i * step + step * 0.14}
                width={step * 0.72}
                y={y(v, ps)}
                height={Math.max(0, m.t + ih - y(v, ps))}
              />
            );
          })
        ) : (
          <path className="line" d={linePath(primary, ps)} />
        )}
        {goal !== undefined && primary === 'slaPct' && (
          <line className="goal-line" x1={m.l} x2={VW - m.r} y1={y(goal, ps)} y2={y(goal, ps)} />
        )}
        {secondary && ss && <path className="line" d={linePath(secondary, ss)} />}
        {secondary === 'slaPct' && goal !== undefined && ss && (
          <line className="goal-line" x1={m.l} x2={VW - m.r} y1={y(goal, ss)} y2={y(goal, ss)} />
        )}
        {anns.map(({ a, k, i }) => (
          <g key={a.id} className={`ann ${a.kind}`}>
            <line x1={x(i)} x2={x(i)} y1={m.t - 6} y2={m.t + ih} />
            <rect className="flag" x={x(i) - 9} y={m.t - 30} width={18} height={18} rx={2} />
            <text x={x(i)} y={m.t - 17} textAnchor="middle">
              {k}
            </text>
          </g>
        ))}
        {hover !== null && <line className="cursor" x1={x(hover)} x2={x(hover)} y1={m.t} y2={m.t + ih} />}
        <rect
          x={m.l}
          y={m.t}
          width={iw}
          height={ih}
          fill="transparent"
          onPointerMove={onMove}
          onPointerLeave={() => setHover(null)}
        />
      </svg>
      <div className="chart-tip" id={tipId} aria-live="polite">
        {hp ? (
          <>
            <span className="label">Week of {longDay(hp.monday)}</span>
            {fmtP.label}: <strong>{fmtP.fmt(hp[primary])}</strong>
            {secondary && (
              <>
                {', '}
                {TREND_METRICS[secondary].label}:{' '}
                <strong>{TREND_METRICS[secondary].fmt(hp[secondary])}</strong>
              </>
            )}
          </>
        ) : (
          <span className="hint">
            Point at a week, or focus the chart and use the arrow keys, to read its numbers.
          </span>
        )}
      </div>
    </div>
  );
}

export function AnnotationList({
  annotations,
  children,
}: {
  annotations: Annotation[];
  children?: (a: Annotation) => ReactNode;
}) {
  if (annotations.length === 0) return null;
  return (
    <ol className="ann-list" aria-label="Annotations">
      {annotations.map((a, k) => (
        <li key={a.id}>
          <span className={`ann-num ${a.kind}`} aria-hidden="true">
            {k + 1}
          </span>
          <span>
            {a.label} <span className="when">{longDay(a.day)}</span>
          </span>
          {children?.(a)}
        </li>
      ))}
    </ol>
  );
}

const RAMP = ['#0c1a3b', '#152c5c', '#23467f', '#6a5a35', '#b98420', '#ffb020'];
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** Hour x weekday heat map. Rows start Monday. Cells outside clinic hours are hatched. */
export function Heatmap({ grid, testId }: { grid: number[][]; testId?: string }) {
  const max = Math.max(1, ...grid.flat());
  const total = grid.flat().reduce((s, v) => s + v, 0);
  let peak = { d: 0, h: 0, v: -1 };
  grid.forEach((row, d) => row.forEach((v, h) => v > peak.v && (peak = { d, h, v })));
  const color = (v: number) =>
    v === 0
      ? RAMP[0]!
      : RAMP[Math.min(RAMP.length - 1, 1 + Math.floor(Math.sqrt(v / max) * (RAMP.length - 1.001)))]!;
  const isOpen = (d: number, h: number) => {
    const w = CLINIC_HOURS[(d + 1) % 7];
    return !!w && h * 60 >= w.open && h * 60 < w.close;
  };
  return (
    <div data-testid={testId}>
      <div
        className="heat"
        role="img"
        aria-label={`Tickets by weekday and hour, ${fmtNumber(total)} in all. Busiest hour: ${DAYS[peak.d]} ${String(peak.h).padStart(2, '0')}:00 with ${peak.v}.`}
      >
        <span />
        {Array.from({ length: 24 }, (_, h) => (
          <span key={h} className="h-label">
            {h}
          </span>
        ))}
        {grid.map((row, d) => [
          <span key={`d${d}`} className="d-label">
            {DAYS[d]}
          </span>,
          ...row.map((v, h) => (
            <span
              key={`${d}-${h}`}
              className={`c ${isOpen(d, h) ? '' : 'closed'}`}
              style={{ background: color(v) }}
              title={`${DAYS[d]} ${String(h).padStart(2, '0')}:00, ${v} ticket${v === 1 ? '' : 's'}`}
            />
          )),
        ])}
      </div>
      <div className="heat-scale">
        <span>Fewer</span>
        <span className="ramp" aria-hidden="true">
          {RAMP.map((c) => (
            <span key={c} style={{ background: c }} />
          ))}
        </span>
        <span>More</span>
        <span>Hatched cells are outside clinic hours.</span>
      </div>
    </div>
  );
}

export function Sparkline({ values, label }: { values: number[]; label: string }) {
  const max = Math.max(1, ...values);
  const w = 120;
  const h = 28;
  const pts = values.map(
    (v, i) => [values.length > 1 ? (i / (values.length - 1)) * w : 0, h - 2 - (v / max) * (h - 4)] as const,
  );
  const d = pts.map(([px, py], i) => `${i ? 'L' : 'M'}${px.toFixed(1)},${py.toFixed(1)}`).join('');
  return (
    <svg className="spark" viewBox={`0 0 ${w} ${h}`} role="img" aria-label={label}>
      <path className="area" d={`${d}L${w},${h}L0,${h}Z`} />
      <path d={d} />
    </svg>
  );
}

export interface BarItem {
  key: string;
  label: string;
  value: number;
  note?: string;
}

export function BarList({
  items,
  testId,
  valueLabel,
}: {
  items: BarItem[];
  testId?: string;
  valueLabel?: (v: number) => string;
}) {
  const max = useMemo(() => Math.max(1, ...items.map((i) => i.value)), [items]);
  return (
    <ul className="bars" data-testid={testId}>
      {items.map((i) => (
        <li key={i.key} className="bar-row">
          <span>{i.label}</span>
          <span className="bar-track" aria-hidden="true">
            <span className="bar-fill" style={{ width: `${(i.value / max) * 100}%`, display: 'block' }} />
          </span>
          <span className="num">{valueLabel ? valueLabel(i.value) : fmtNumber(i.value)}</span>
          <span className="num meta">{i.note ?? ''}</span>
        </li>
      ))}
    </ul>
  );
}
