import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useRecurring, useWeekly } from '../app/derived';
import { useStore } from '../app/store';
import { setIntroHidden } from '../data/repo';
import { AUTOMATION } from '../domain/clusters';
import { byCategory, scorecard } from '../domain/metrics';
import { previousPeriod } from '../domain/periods';
import { fmtNumber, fmtPct, kpis } from '../domain/report';
import { ATTAINMENT_GOAL } from '../domain/sla';
import { AgeBars, Board, SlaByPriority, type BoardCell } from '../ui/blocks';
import { AnnotationList, BarList, TrendChart } from '../ui/charts';
import { PageHead, Panel, PeriodPicker, usePeriod } from '../ui/kit';

function StartHere() {
  const { run } = useStore();
  return (
    <section className="intro" aria-labelledby="start-here">
      <div>
        <h2 id="start-here">Start here</h2>
        <p>
          This is the scorecard a small IT team uses to show leadership how its service desk is doing. It
          reads a year of tickets from a three-person desk at a nine-clinic healthcare group and answers the
          questions leaders ask: are we meeting our promises, how fast do we fix things, what keeps breaking,
          and what should we automate next.
        </p>
        <div className="intro-actions">
          <Link className="btn btn-primary" to="/reports/eod">
            Today&apos;s EOD report
          </Link>
          <Link className="btn" to="/recurring">
            What to automate
          </Link>
          <button type="button" className="btn" onClick={() => void run((db) => setIntroHidden(db, true))}>
            Hide this panel
          </button>
        </div>
      </div>
      <ol>
        <li>
          The big amber numbers are this period. Arrows compare with the period before, green when it got
          better.
        </li>
        <li>SLA clocks count clinic hours only and stop while the desk waits on the requester.</li>
        <li>Switch month, quarter or year above. Every figure, chart and report follows.</li>
        <li>All data is synthetic and stays in your browser.</li>
      </ol>
    </section>
  );
}

export function Overview() {
  const store = useStore();
  const { cal, facts, dataset, annotations, introHidden } = store;
  const pp = usePeriod('quarter');
  const { period } = pp;
  const prev = previousPeriod(period);
  const hasPrev = prev.lastDay >= dataset.firstDay;
  const cur = useMemo(() => scorecard(cal, facts, period, dataset.asOf), [cal, facts, period, dataset.asOf]);
  const before = useMemo(
    () => (hasPrev ? scorecard(cal, facts, prev, dataset.asOf) : null),
    [cal, facts, prev, hasPrev, dataset.asOf],
  );
  const weekly = useWeekly();
  const recurring = useRecurring();
  const cats = useMemo(() => byCategory(facts, period, prev), [facts, period, prev]);
  const k = Object.fromEntries(kpis(cur, before).map((x) => [x.id, x]));
  const prevLabel = prev.label;
  const endLabel = period.end > dataset.asOf ? 'Open now' : 'Open at period end';

  const rows: BoardCell[][] = [
    [
      { kpi: k.created!, label: 'Tickets', decimals: 0, digits: 4, spoken: (v) => `${v} tickets` },
      {
        kpi: k.sla!,
        label: 'SLA met',
        unit: '%',
        decimals: 1,
        digits: 3,
        spoken: (v) => `${v} percent resolved inside SLA`,
      },
      {
        kpi: k['ttr-median']!,
        label: 'Median resolve',
        unit: 'h',
        decimals: 1,
        digits: 3,
        spoken: (v) => `${v} clinic hours median time to resolve`,
      },
      {
        kpi: k.fcr!,
        label: 'First contact fix',
        unit: '%',
        decimals: 1,
        digits: 3,
        spoken: (v) => `${v} percent fixed on first contact`,
      },
      {
        kpi: k.reopen!,
        label: 'Reopened',
        unit: '%',
        decimals: 1,
        digits: 3,
        spoken: (v) => `${v} percent reopened`,
      },
      {
        kpi: k.backlog!,
        label: endLabel,
        decimals: 0,
        digits: 3,
        spoken: (v) => `${v} tickets open`,
        foot: `${cur.backlog.breached} past SLA`,
      },
    ],
    [
      {
        kpi: k['response-sla']!,
        label: 'Response SLA met',
        unit: '%',
        decimals: 1,
        digits: 3,
        spoken: (v) => `${v} percent responded inside SLA`,
      },
      {
        kpi: k['first-response']!,
        label: 'Median first response',
        unit: 'min',
        decimals: 0,
        digits: 3,
        spoken: (v) => `${v} minutes`,
      },
      {
        kpi: k['ttr-p90']!,
        label: '90th pct resolve',
        unit: 'h',
        decimals: 1,
        digits: 3,
        spoken: (v) => `${v} clinic hours`,
      },
      {
        kpi: k['after-hours']!,
        label: 'After hours',
        unit: '%',
        decimals: 1,
        digits: 3,
        spoken: (v) => `${v} percent arrived after hours`,
      },
    ],
  ];

  const top = recurring
    .filter((r) => store.plans[r.key] !== 'dismissed' && store.plans[r.key] !== 'done')
    .slice(0, 4);

  return (
    <>
      {!introHidden && <StartHere />}
      <PageHead
        title="Scoreboard"
        lede={
          <>
            {period.label}, compared with {prevLabel}. Times are clinic hours, Eastern.
          </>
        }
      >
        <PeriodPicker {...pp} />
      </PageHead>

      <Board rows={rows} prevLabel={prevLabel} testId="board" />

      <div className="grid grid-3-1">
        <Panel
          title="SLA by priority"
          sub={`Share of tickets resolved inside target, decided in ${period.label}. The white mark is the ${ATTAINMENT_GOAL}% goal.`}
        >
          <SlaByPriority cur={cur} prev={before} />
        </Panel>
        <Panel
          title="Backlog age"
          sub={`${fmtNumber(cur.backlog.open)} open, ${cur.backlog.waiting} waiting on the requester.`}
        >
          <AgeBars backlog={cur.backlog} />
        </Panel>
      </div>

      <div className="stack mt">
        <Panel
          title="The season so far"
          sub="Tickets per week with resolution SLA met. The shaded band is the period you picked; numbered flags are changes and events."
          action={<Link to="/trends">Open trends</Link>}
        >
          <TrendChart
            points={weekly}
            primary="created"
            secondary="slaPct"
            annotations={annotations}
            highlight={period}
            goal={ATTAINMENT_GOAL}
            height={280}
            testId="season-chart"
          />
          <div className="chart-legend">
            <span className="key">
              <i aria-hidden="true" /> Tickets per week (left)
            </span>
            <span className="key">
              <i className="line" aria-hidden="true" /> SLA met (right)
            </span>
            <span className="key">
              <i className="goal" aria-hidden="true" /> {ATTAINMENT_GOAL}% goal
            </span>
          </div>
          <AnnotationList annotations={annotations} />
        </Panel>

        <div className="grid grid-2">
          <Panel
            title="What people asked for"
            sub={`Tickets by category in ${period.label}, with ${prevLabel} alongside.`}
          >
            <BarList
              testId="categories"
              items={cats.map((c) => ({
                key: c.key,
                label: c.label,
                value: c.count,
                note: hasPrev ? `was ${fmtNumber(c.previous)}` : '',
              }))}
            />
          </Panel>
          <Panel
            title="Automate next"
            sub="Recurring issues ranked by clinic hours a year they would give back."
            action={<Link to="/recurring">All recurring issues</Link>}
          >
            {top.length === 0 ? (
              <p className="hint">Nothing recurring enough yet.</p>
            ) : (
              <ul className="rows" data-testid="automate-next">
                {top.map((r) => (
                  <li key={r.key}>
                    <div className="row-line">
                      <strong>{r.label}</strong>
                      <span className="mono">{Math.round(r.hoursSavedPerYear)} h a year</span>
                    </div>
                    <div className="meta">
                      {fmtNumber(Math.round(r.perYear))} tickets a year. {AUTOMATION[r.kind].label}
                      {r.kbCandidate ? '. Knowledge article candidate' : ''}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
        <p className="hint">
          Resolution SLA met: {fmtPct(cur.resolveSla.pct)} ({fmtNumber(cur.resolveSla.num)} of{' '}
          {fmtNumber(cur.resolveSla.den)}). How each number is worked out is on{' '}
          <Link to="/method">Method and data</Link>.
        </p>
      </div>
    </>
  );
}
