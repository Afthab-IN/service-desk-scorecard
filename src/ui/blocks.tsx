import { Link } from 'react-router-dom';
import type { Backlog, Rate, Scorecard } from '../domain/metrics';
import { fmtNumber, fmtPct, type Kpi } from '../domain/report';
import { ATTAINMENT_GOAL, describeTarget } from '../domain/sla';
import { PRIORITIES, PRIORITY_LABEL, type Priority } from '../domain/types';
import { Delta } from './kit';
import { Led, ledText } from './Led';

export interface BoardCell {
  kpi: Kpi;
  label: string;
  unit?: string;
  decimals: number;
  digits: number;
  spoken: (v: string) => string;
  foot?: string;
}

export function Board({
  rows,
  prevLabel,
  testId,
}: {
  rows: BoardCell[][];
  prevLabel: string;
  testId?: string;
}) {
  let n = 0;
  return (
    <div className="board" data-testid={testId}>
      {rows.map((row, r) => (
        <div key={r} className={`board-row ${r > 0 ? 'small' : ''}`}>
          {row.map((c) => {
            const v = ledText(c.kpi.value, c.decimals);
            n++;
            return (
              <div key={c.kpi.id} className="cell" data-kpi={c.kpi.id}>
                <span className="cell-label">{c.label}</span>
                <span className="cell-value">
                  <Led
                    value={v}
                    label={v === null ? `${c.label}: no data` : c.spoken(v)}
                    digits={c.digits}
                    power
                    delay={n * 0.04}
                  />
                  {c.unit && v !== null && (
                    <span className="unit" aria-hidden="true">
                      {c.unit}
                    </span>
                  )}
                </span>
                <span className="cell-foot">
                  <Delta kpi={c.kpi} prevLabel={prevLabel} />
                  {c.foot && <span>{c.foot}</span>}
                </span>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

function SlaRow({ p, rate, prev }: { p: Priority; rate: Rate; prev: Rate | null }) {
  const pctV = rate.pct;
  const under = pctV !== null && pctV < ATTAINMENT_GOAL;
  return (
    <div className="sla-row" data-priority={p}>
      <div className="sla-name">
        <strong>
          {p} {PRIORITY_LABEL[p]}
        </strong>
        <span>{describeTarget(p)}</span>
      </div>
      <div className="sla-meter-wrap">
        <div
          className="sla-meter"
          role="meter"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pctV === null ? undefined : Math.round(pctV * 10) / 10}
          aria-label={`${p} resolution SLA met`}
        >
          {pctV !== null && <span className={`fill ${under ? 'under' : ''}`} style={{ width: `${pctV}%` }} />}
          <span className="goal" style={{ left: `${ATTAINMENT_GOAL}%` }} aria-hidden="true" />
        </div>
        <div className="sla-meter-scale" aria-hidden="true">
          <span>0%</span>
          <span>Goal {ATTAINMENT_GOAL}%</span>
        </div>
      </div>
      <div className="sla-figure">
        <Led
          value={ledText(pctV, 1)}
          label={pctV === null ? `${p}: no tickets` : `${fmtPct(pctV)} met`}
          digits={3}
          tone={pctV === null ? 'led' : under ? 'bad' : 'led'}
        />
        <small>
          {rate.den === 0 ? 'No tickets decided' : `${fmtNumber(rate.num)} of ${fmtNumber(rate.den)} met`}
          {prev && prev.pct !== null ? `, was ${fmtPct(prev.pct)}` : ''}
        </small>
      </div>
    </div>
  );
}

export function SlaByPriority({ cur, prev }: { cur: Scorecard; prev: Scorecard | null }) {
  return (
    <div className="sla-rows" data-testid="sla-by-priority">
      {PRIORITIES.map((p) => (
        <SlaRow key={p} p={p} rate={cur.slaByPriority[p]} prev={prev ? prev.slaByPriority[p] : null} />
      ))}
    </div>
  );
}

export function AgeBars({ backlog, linkOldest = true }: { backlog: Backlog; linkOldest?: boolean }) {
  const max = Math.max(1, ...backlog.buckets.map((b) => b.count));
  return (
    <div data-testid="backlog">
      <div
        className="age-bars"
        role="img"
        aria-label={`Open tickets by age: ${backlog.buckets.map((b) => `${b.label} ${b.count}`).join(', ')}`}
      >
        {backlog.buckets.map((b, i) => (
          <div key={b.label} className={`col ${i >= 3 ? 'old' : ''}`}>
            <b>{b.count}</b>
            <span style={{ height: `${(b.count / max) * 80}%` }} />
          </div>
        ))}
      </div>
      <div className="age-labels" aria-hidden="true">
        {backlog.buckets.map((b) => (
          <span key={b.label}>{b.label}</span>
        ))}
      </div>
      {linkOldest && backlog.oldest.length > 0 && (
        <ul className="rows" aria-label="Oldest open tickets">
          {backlog.oldest.slice(0, 4).map((o) => (
            <li key={o.facts.ticket.id}>
              <div className="row-line">
                <Link to={`/tickets/${o.facts.ticket.id}`}>
                  <span className="mono">{o.facts.ticket.id}</span> {o.facts.ticket.title}
                </Link>
                <span className="meta">
                  {Math.floor(o.ageMs / 86_400_000)} days{o.waiting ? ', waiting on requester' : ''}
                  {o.breached ? ', past SLA' : ''}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
