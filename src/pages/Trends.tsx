import { TrashIcon } from '@phosphor-icons/react';
import { useMemo, useState, type FormEvent } from 'react';
import { useCoveredDays, useWeekly } from '../app/derived';
import { useStore } from '../app/store';
import { addAnnotation, deleteAnnotation } from '../data/repo';
import { byChannel, departmentDemand, heatmap, scorecard } from '../domain/metrics';
import { monthPeriod, previousPeriod } from '../domain/periods';
import { fmtHours, fmtNumber, fmtPct } from '../domain/report';
import { ATTAINMENT_GOAL } from '../domain/sla';
import { longDay } from '../domain/time';
import { CATEGORY_BY_ID, CHANNELS, type AnnotationKind } from '../domain/types';
import { AnnotationList, BarList, Heatmap, TREND_METRICS, TrendChart, type TrendMetric } from '../ui/charts';
import { PageHead, Panel, PeriodPicker, usePeriod } from '../ui/kit';

function AddAnnotation() {
  const { run, dataset } = useStore();
  const [day, setDay] = useState('');
  const [label, setLabel] = useState('');
  const [kind, setKind] = useState<AnnotationKind>('change');
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!day) return setError('Pick a date.');
    if (!label.trim()) return setError('Write a short label.');
    const ok = await run((db) => addAnnotation(db, day, label, kind), 'Annotation added.');
    if (ok) {
      setLabel('');
      setDay('');
    }
  };
  return (
    <form className="filters" onSubmit={submit} aria-label="Add an annotation" noValidate>
      <label className="field">
        <span>Date</span>
        <input
          type="date"
          value={day}
          min={dataset.firstDay}
          max={dataset.lastDay}
          onChange={(e) => setDay(e.target.value)}
        />
      </label>
      <label className="field grow">
        <span>Label</span>
        <input
          value={label}
          maxLength={60}
          placeholder="For example: new laptops for billing"
          onChange={(e) => setLabel(e.target.value)}
        />
      </label>
      <label className="field">
        <span>Kind</span>
        <select value={kind} onChange={(e) => setKind(e.target.value as AnnotationKind)}>
          <option value="change">Change</option>
          <option value="incident">Incident</option>
          <option value="people">People</option>
        </select>
      </label>
      <button type="submit" className="btn btn-primary">
        Add annotation
      </button>
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

export function Trends() {
  const { cal, facts, dataset, annotations, run } = useStore();
  const pp = usePeriod('year');
  const { period } = pp;
  const weekly = useWeekly();
  const [metric, setMetric] = useState<TrendMetric>('created');
  const days = useCoveredDays(period);
  const grid = useMemo(() => heatmap(facts, period), [facts, period]);
  const depts = useMemo(() => departmentDemand(facts, period, days), [facts, period, days]);
  const channels = useMemo(() => byChannel(facts, period, previousPeriod(period), CHANNELS), [facts, period]);
  const months = useMemo(() => {
    const out: { key: string; label: string; count: number; pct: number | null }[] = [];
    for (let m = 1; m <= 12; m++) {
      const y = Number(dataset.lastDay.slice(0, 4));
      const p = monthPeriod(y, m);
      if (p.firstDay > dataset.lastDay || p.lastDay < dataset.firstDay) continue;
      const s = scorecard(cal, facts, p, dataset.asOf);
      out.push({ key: p.id, label: p.label.split(' ')[0]!, count: s.afterHours.num, pct: s.afterHours.pct });
    }
    return out;
  }, [cal, facts, dataset]);

  return (
    <>
      <PageHead
        title="Trends"
        lede="How the year moved week by week, when tickets arrive and who raises them."
      >
        <PeriodPicker {...pp} />
      </PageHead>

      <div className="stack">
        <Panel
          title="Week by week"
          sub="The whole data year. The shaded band is the period picked above."
          action={
            <div className="seg" role="group" aria-label="Measure">
              {(Object.keys(TREND_METRICS) as TrendMetric[]).map((m) => (
                <button key={m} type="button" aria-pressed={metric === m} onClick={() => setMetric(m)}>
                  {TREND_METRICS[m].label}
                </button>
              ))}
            </div>
          }
        >
          <TrendChart
            points={weekly}
            primary={metric}
            annotations={annotations}
            highlight={period}
            goal={ATTAINMENT_GOAL}
            testId="trend-chart"
          />
          <AnnotationList annotations={annotations} />
          <details className="mt">
            <summary>Show the numbers</summary>
            <div className="table-wrap mt">
              <table>
                <thead>
                  <tr>
                    <th>Week of</th>
                    <th className="num">Created</th>
                    <th className="num">Resolved</th>
                    <th className="num">SLA met</th>
                    <th className="num">Median resolve</th>
                    <th className="num">Open at end</th>
                    <th className="num">After hours</th>
                  </tr>
                </thead>
                <tbody>
                  {weekly.map((w) => (
                    <tr key={w.monday}>
                      <td>{longDay(w.monday)}</td>
                      <td className="num">{w.created}</td>
                      <td className="num">{w.resolved}</td>
                      <td className="num">{fmtPct(w.slaPct)}</td>
                      <td className="num">{fmtHours(w.medianResolveH)}</td>
                      <td className="num">{w.backlog}</td>
                      <td className="num">{fmtPct(w.afterHoursPct)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </Panel>

        <Panel
          title="Annotations"
          sub="Changes and events that explain the curve. They show on every trend chart and in the leadership reports."
        >
          <AnnotationList annotations={annotations}>
            {(a) => (
              <button
                type="button"
                className="btn btn-icon btn-small"
                aria-label={`Delete annotation: ${a.label}`}
                onClick={() => void run((db) => deleteAnnotation(db, a.id), 'Annotation deleted.')}
              >
                <TrashIcon aria-hidden="true" />
              </button>
            )}
          </AnnotationList>
          {annotations.length === 0 && <p className="hint">No annotations yet.</p>}
          <div className="mt">
            <AddAnnotation />
          </div>
        </Panel>

        <div className="grid grid-3-1">
          <Panel
            title="When tickets arrive"
            sub={`Created tickets by weekday and hour, Eastern, ${period.label}.`}
          >
            <Heatmap grid={grid} testId="heatmap" />
          </Panel>
          <Panel title="After-hours load" sub="Tickets created outside clinic hours, by month.">
            <BarList
              testId="after-hours"
              items={months.map((m) => ({
                key: m.key,
                label: m.label,
                value: m.count,
                note: fmtPct(m.pct, 0),
              }))}
            />
          </Panel>
        </div>

        <div className="grid grid-3-1">
          <Panel
            title="Department demand"
            sub={`Tickets per person per 30 days shows which teams lean on the desk hardest. ${period.label}.`}
          >
            <div className="table-wrap">
              <table data-testid="departments">
                <thead>
                  <tr>
                    <th>Department</th>
                    <th className="num">Staff</th>
                    <th className="num">Tickets</th>
                    <th className="num">Per person per 30 days</th>
                    <th className="num">After hours</th>
                    <th>Top category</th>
                  </tr>
                </thead>
                <tbody>
                  {depts.map((d) => (
                    <tr key={d.department}>
                      <td>{d.department}</td>
                      <td className="num">{d.headcount}</td>
                      <td className="num">{fmtNumber(d.count)}</td>
                      <td className="num">{d.perHeadPer30.toFixed(2)}</td>
                      <td className="num">{fmtPct(d.afterHoursPct, 0)}</td>
                      <td>
                        {d.topCategory
                          ? `${CATEGORY_BY_ID[d.topCategory].label} (${d.topCategoryCount})`
                          : 'None'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
          <Panel title="Channels" sub={`How tickets came in, ${period.label}.`}>
            <BarList
              items={channels.map((c) => ({
                key: c.key,
                label: c.label,
                value: c.count,
                note: fmtPct(c.share, 0),
              }))}
            />
          </Panel>
        </div>
      </div>
    </>
  );
}
