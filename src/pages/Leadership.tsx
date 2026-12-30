import { CaretLeftIcon, CaretRightIcon, PrinterIcon } from '@phosphor-icons/react';
import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useRecurring } from '../app/derived';
import { useStore } from '../app/store';
import { AUTOMATION } from '../domain/clusters';
import { byCategory, scorecard } from '../domain/metrics';
import {
  monthPeriod,
  nextPeriod,
  parsePeriod,
  previousPeriod,
  quarterPeriod,
  weekPeriod,
  type Period,
} from '../domain/periods';
import { fmtNumber, fmtPct, fmtValue, highlights, kpis } from '../domain/report';
import { describeTarget, formatDuration } from '../domain/sla';
import { dayKey, longDay, stamp } from '../domain/time';
import { CATEGORY_BY_ID, PRIORITIES, PRIORITY_LABEL } from '../domain/types';
import { Delta, PageHead } from '../ui/kit';
import { ReportTabs } from './ReportTabs';

type Kind = 'week' | 'month' | 'quarter';

function containing(kind: Kind, day: string): Period {
  const y = Number(day.slice(0, 4));
  const m = Number(day.slice(5, 7));
  if (kind === 'week') return weekPeriod(day);
  if (kind === 'quarter') return quarterPeriod(y, Math.floor((m - 1) / 3) + 1);
  return monthPeriod(y, m);
}

export function Leadership() {
  const { cal, facts, dataset, annotations, plans } = useStore();
  const [params, setParams] = useSearchParams();
  const parsed = parsePeriod(params.get('p') ?? '');
  const period =
    parsed &&
    (parsed.kind === 'week' || parsed.kind === 'month' || parsed.kind === 'quarter') &&
    parsed.lastDay >= dataset.firstDay &&
    parsed.firstDay <= dataset.lastDay
      ? parsed
      : containing('month', dataset.lastDay);
  const kind = period.kind as Kind;
  const prev = previousPeriod(period);
  const hasPrev = prev.lastDay >= dataset.firstDay;
  const setP = (p: Period) => setParams(new URLSearchParams({ p: p.id }), { replace: true });

  const cur = useMemo(() => scorecard(cal, facts, period, dataset.asOf), [cal, facts, period, dataset.asOf]);
  const before = useMemo(
    () => (hasPrev ? scorecard(cal, facts, prev, dataset.asOf) : null),
    [cal, facts, prev, hasPrev, dataset.asOf],
  );
  const cats = useMemo(() => byCategory(facts, period, prev), [facts, period, prev]);
  const list = kpis(cur, before);
  const lines = highlights({ cur, prev: before, categories: cats, prevLabel: prev.label });
  const p1s = facts.filter(
    (f) => f.ticket.priority === 'P1' && f.created >= period.start && f.created < period.end,
  );
  const recurring = useRecurring();
  const inPeriod = (ids: string[]) =>
    ids.filter((id) => {
      const f = facts.find((x) => x.ticket.id === id);
      return f && f.created >= period.start && f.created < period.end;
    }).length;
  const topRecurring = recurring.filter((r) => plans[r.key] !== 'dismissed').slice(0, 5);
  const events = annotations.filter((a) => a.day >= period.firstDay && a.day <= period.lastDay);
  const partial = period.end > dataset.asOf;
  const title = kind === 'week' ? period.label : period.label;

  return (
    <>
      <div className="no-print">
        <PageHead
          title="Reports"
          lede="A one-page report for leadership. It prints cleanly or saves as PDF."
        />
        <ReportTabs />
        <div className="filters" role="group" aria-label="Report period">
          <div className="seg">
            {(['week', 'month', 'quarter'] as Kind[]).map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={kind === k}
                onClick={() =>
                  setP(containing(k, period.lastDay < dataset.lastDay ? period.lastDay : dataset.lastDay))
                }
              >
                {k === 'week' ? 'Weekly' : k === 'month' ? 'Monthly' : 'Quarterly'}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="btn btn-icon"
            aria-label={`Previous: ${prev.label}`}
            disabled={!hasPrev}
            onClick={() => setP(prev)}
          >
            <CaretLeftIcon weight="bold" aria-hidden="true" />
          </button>
          <button
            type="button"
            className="btn btn-icon"
            aria-label={`Next: ${nextPeriod(period).label}`}
            disabled={nextPeriod(period).firstDay > dataset.lastDay}
            onClick={() => setP(nextPeriod(period))}
          >
            <CaretRightIcon weight="bold" aria-hidden="true" />
          </button>
          <button type="button" className="btn btn-primary" onClick={() => window.print()}>
            <PrinterIcon weight="bold" aria-hidden="true" />
            Print or save as PDF
          </button>
        </div>
      </div>

      <article className="report" data-testid="report" aria-labelledby="report-title">
        <header className="report-head">
          <div>
            <p className="report-kicker">Cedarline Health IT, service desk report</p>
            <h1 id="report-title">{title}</h1>
          </div>
          <div className="meta">
            <div>
              {longDay(period.firstDay)} to {longDay(period.lastDay)}
              {partial ? ` (to ${stamp(dataset.asOf)})` : ''}
            </div>
            <div>Compared with {hasPrev ? prev.label : 'no earlier data'}</div>
            <div>Clinic hours: Mon to Fri 8:00 to 18:00, Sat 8:00 to 12:00, Eastern</div>
          </div>
        </header>

        <section aria-labelledby="r-summary">
          <h2 id="r-summary">Summary</h2>
          <ul className="highlights" data-testid="highlights">
            {lines.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="r-score">
          <h2 id="r-score">Scorecard</h2>
          <div className="report-kpis">
            {list.map((k) => (
              <div key={k.id}>
                <div className="k-label">{k.label}</div>
                <div className="k-value">{fmtValue(k.value, k.format)}</div>
                <div className="k-prev">
                  <Delta kpi={k} prevLabel={prev.label} />{' '}
                  {k.previous !== null ? `was ${fmtValue(k.previous, k.format)}` : ''}
                </div>
              </div>
            ))}
          </div>
        </section>

        <section aria-labelledby="r-sla">
          <h2 id="r-sla">SLA by priority</h2>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Priority</th>
                  <th>Target</th>
                  <th className="num">Met</th>
                  <th className="num">Decided</th>
                  <th className="num">Attainment</th>
                  <th className="num">{hasPrev ? prev.label : 'Before'}</th>
                </tr>
              </thead>
              <tbody>
                {PRIORITIES.map((p) => (
                  <tr key={p}>
                    <td>
                      {p} {PRIORITY_LABEL[p]}
                    </td>
                    <td>{describeTarget(p)}</td>
                    <td className="num">{cur.slaByPriority[p].num}</td>
                    <td className="num">{cur.slaByPriority[p].den}</td>
                    <td className="num">{fmtPct(cur.slaByPriority[p].pct)}</td>
                    <td className="num">{before ? fmtPct(before.slaByPriority[p].pct) : 'n/a'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section aria-labelledby="r-cats">
          <h2 id="r-cats">What people asked for</h2>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Category</th>
                  <th className="num">Tickets</th>
                  <th className="num">Share</th>
                  <th className="num">{hasPrev ? prev.label : 'Before'}</th>
                  <th className="num">Median resolve</th>
                  <th className="num">SLA met</th>
                </tr>
              </thead>
              <tbody>
                {cats
                  .filter((c) => c.count > 0)
                  .slice(0, 8)
                  .map((c) => (
                    <tr key={c.key}>
                      <td>{c.label}</td>
                      <td className="num">{fmtNumber(c.count)}</td>
                      <td className="num">{fmtPct(c.share, 0)}</td>
                      <td className="num">{hasPrev ? fmtNumber(c.previous) : 'n/a'}</td>
                      <td className="num">
                        {c.medianResolveH === null ? 'n/a' : `${c.medianResolveH.toFixed(1)} h`}
                      </td>
                      <td className="num">{fmtPct(c.slaPct)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </section>

        <section aria-labelledby="r-p1">
          <h2 id="r-p1">Critical incidents</h2>
          {p1s.length === 0 ? (
            <p>No critical (P1) tickets this period.</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Ticket</th>
                    <th>What happened</th>
                    <th>Opened</th>
                    <th className="num">Time to resolve</th>
                    <th>SLA</th>
                  </tr>
                </thead>
                <tbody>
                  {p1s.map((f) => (
                    <tr key={f.ticket.id}>
                      <td>
                        <Link to={`/tickets/${f.ticket.id}`}>{f.ticket.id}</Link>
                      </td>
                      <td>{f.ticket.title}</td>
                      <td>{stamp(f.created)}</td>
                      <td className="num">{f.lc.resolved ? formatDuration(f.resolve.elapsedMs) : 'Open'}</td>
                      <td>
                        {f.resolve.state === 'met'
                          ? 'Met'
                          : f.resolve.state === 'breached'
                            ? 'Missed'
                            : 'Running'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section aria-labelledby="r-backlog">
          <h2 id="r-backlog">Backlog</h2>
          <p>
            {fmtNumber(cur.backlog.open)} open {partial ? 'now' : 'at the end of the period'}:{' '}
            {cur.backlog.buckets.map((b) => `${b.count} ${b.label.toLowerCase()}`).join(', ')}.
          </p>
          {cur.backlog.oldest.length > 0 && (
            <div className="table-wrap mt">
              <table>
                <thead>
                  <tr>
                    <th>Oldest</th>
                    <th>Title</th>
                    <th className="num">Age</th>
                    <th>State</th>
                  </tr>
                </thead>
                <tbody>
                  {cur.backlog.oldest.slice(0, 5).map((o) => (
                    <tr key={o.facts.ticket.id}>
                      <td>
                        <Link to={`/tickets/${o.facts.ticket.id}`}>{o.facts.ticket.id}</Link>
                      </td>
                      <td>{o.facts.ticket.title}</td>
                      <td className="num">{Math.floor(o.ageMs / 86_400_000)} days</td>
                      <td>
                        {o.waiting
                          ? 'Waiting on requester'
                          : o.facts.ticket.escalated
                            ? 'With vendor'
                            : 'Open'}
                        {o.breached ? ', past SLA' : ''}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section aria-labelledby="r-auto">
          <h2 id="r-auto">What to automate next</h2>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Recurring issue</th>
                  <th className="num">This period</th>
                  <th>Suggestion</th>
                  <th className="num">Hours a year back</th>
                </tr>
              </thead>
              <tbody>
                {topRecurring.map((r) => (
                  <tr key={r.key}>
                    <td>
                      {r.label} <span className="meta">({CATEGORY_BY_ID[r.category].label})</span>
                    </td>
                    <td className="num">{inPeriod(r.ticketIds)}</td>
                    <td>{AUTOMATION[r.kind].label}</td>
                    <td className="num">{Math.round(r.hoursSavedPerYear)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {events.length > 0 && (
          <section aria-labelledby="r-events">
            <h2 id="r-events">Changes and events</h2>
            <ul className="highlights">
              {events.map((a) => (
                <li key={a.id}>
                  {longDay(a.day)}: {a.label}
                </li>
              ))}
            </ul>
          </section>
        )}

        <footer className="report-foot">
          SLA clocks count clinic hours (P1 runs around the clock) and stop while waiting on the requester.
          Medians and 90th percentiles use linear interpolation. First contact resolution covers incidents
          only. Snapshot {longDay(dayKey(dataset.asOf))}. Synthetic demo data for a fictional organisation.
        </footer>
      </article>
    </>
  );
}
