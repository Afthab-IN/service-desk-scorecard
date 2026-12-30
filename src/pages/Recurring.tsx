import { DownloadSimpleIcon } from '@phosphor-icons/react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useRecurring } from '../app/derived';
import { useStore } from '../app/store';
import { setPlan, type PlanStatus } from '../data/repo';
import { AUTOMATION, type RecurringIssue } from '../domain/clusters';
import { toCsv } from '../domain/csv';
import { fmtNumber } from '../domain/report';
import { CATEGORIES, CATEGORY_BY_ID, RESOLUTION_LABEL, type CategoryId } from '../domain/types';
import { Sparkline } from '../ui/charts';
import { Empty, PageHead, Panel, download } from '../ui/kit';
import { Led } from '../ui/Led';

const KIND_TONE: Record<RecurringIssue['kind'], string> = {
  'self-service': 'good',
  script: 'sky',
  'knowledge-article': 'amber',
  'request-workflow': '',
  'problem-record': 'bad',
};

const TOP = 10;

const PLAN_LABEL: Record<PlanStatus, string> = {
  planned: 'Planned',
  done: 'Shipped',
  dismissed: 'Dismissed',
};

function monthsOf(first: string, last: string): string[] {
  const out: string[] = [];
  let y = Number(first.slice(0, 4));
  let m = Number(first.slice(5, 7));
  const end = last.slice(0, 7);
  for (let guard = 0; guard < 60; guard++) {
    const key = `${y}-${String(m).padStart(2, '0')}`;
    out.push(key);
    if (key >= end) break;
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }
  return out;
}

export function Recurring() {
  const { plans, run, factsById, dataset } = useStore();
  const issues = useRecurring();
  const [cat, setCat] = useState<CategoryId | 'all'>('all');
  const [showDismissed, setShowDismissed] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const months = useMemo(() => monthsOf(dataset.firstDay, dataset.lastDay), [dataset]);

  const monthly = useMemo(() => {
    const m = new Map<string, number[]>();
    for (const i of issues) {
      const counts = months.map(() => 0);
      for (const id of i.ticketIds) {
        const f = factsById.get(id);
        if (!f) continue;
        const k = months.indexOf(f.day.slice(0, 7));
        if (k >= 0) counts[k]!++;
      }
      m.set(i.key, counts);
    }
    return m;
  }, [issues, factsById, months]);

  const visible = issues.filter(
    (i) => (cat === 'all' || i.category === cat) && (showDismissed || plans[i.key] !== 'dismissed'),
  );
  const live = issues.filter((i) => plans[i.key] !== 'dismissed');
  const totalHours = live.reduce((s, i) => s + i.hoursSavedPerYear, 0);
  const covered = live.reduce((s, i) => s + i.count, 0);
  const totalTickets = factsById.size;
  const kb = live.filter((i) => i.kbCandidate).length;

  const exportCsv = () => {
    const rows = issues.map((i, k) => [
      k + 1,
      i.label,
      CATEGORY_BY_ID[i.category].label,
      i.count,
      Math.round(i.perYear),
      Math.round(i.avgWorkMinutes),
      AUTOMATION[i.kind].label,
      Math.round(AUTOMATION[i.kind].deflection * 100),
      i.hoursSavedPerYear.toFixed(1),
      i.kbCandidate ? 'yes' : 'no',
      i.topFix.note,
      i.suggestion,
      plans[i.key] ?? '',
    ]);
    download(
      'recurring-issues.csv',
      toCsv(
        [
          'rank',
          'issue',
          'category',
          'tickets',
          'per_year',
          'avg_hands_on_min',
          'suggestion_type',
          'deflection_pct',
          'hours_saved_per_year',
          'kb_candidate',
          'top_fix',
          'suggestion',
          'plan',
        ],
        rows,
      ),
    );
  };

  return (
    <>
      <PageHead
        title="Recurring issues"
        lede="Tickets with the same category and similar titles, grouped. Each group gets an automate-this suggestion and an estimate of the hands-on hours it would save in a year."
      >
        <button type="button" className="btn" onClick={exportCsv}>
          <DownloadSimpleIcon weight="bold" aria-hidden="true" />
          Export CSV
        </button>
      </PageHead>

      <div className="board" data-testid="recurring-board">
        <div className="board-row small">
          <div className="cell">
            <span className="cell-label">Recurring patterns</span>
            <span className="cell-value">
              <Led value={String(live.length)} label={`${live.length} recurring patterns`} digits={2} />
            </span>
          </div>
          <div className="cell">
            <span className="cell-label">Tickets they cover</span>
            <span className="cell-value">
              <Led
                value={((covered / Math.max(1, totalTickets)) * 100).toFixed(0)}
                label={`${Math.round((covered / Math.max(1, totalTickets)) * 100)} percent of tickets`}
                digits={3}
              />
              <span className="unit">%</span>
            </span>
          </div>
          <div className="cell">
            <span className="cell-label">Hours a year back</span>
            <span className="cell-value">
              <Led
                value={totalHours.toFixed(0)}
                label={`${Math.round(totalHours)} hours a year`}
                digits={4}
              />
              <span className="unit">h</span>
            </span>
          </div>
          <div className="cell">
            <span className="cell-label">Knowledge article candidates</span>
            <span className="cell-value">
              <Led value={String(kb)} label={`${kb} knowledge article candidates`} digits={2} />
            </span>
          </div>
        </div>
      </div>

      <Panel
        title="Automate this"
        sub={`Ranked by hours saved. ${fmtNumber(Math.round(totalHours))} hours a year is about ${(totalHours / 1700).toFixed(1)} of a full-time person on a three-person team.`}
        testId="recurring-list"
      >
        <div className="filters">
          <label className="field">
            <span>Category</span>
            <select value={cat} onChange={(e) => setCat(e.target.value as CategoryId | 'all')}>
              <option value="all">All categories</option>
              {CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
          <label className="key">
            <input
              type="checkbox"
              checked={showDismissed}
              onChange={(e) => setShowDismissed(e.target.checked)}
            />
            Show dismissed
          </label>
        </div>
        {visible.length === 0 ? (
          <Empty title="Nothing here">
            <p>No recurring issues match. Try another category or show dismissed ones.</p>
          </Empty>
        ) : (
          <ol className="rows" aria-label="Recurring issues">
            {(showAll ? visible : visible.slice(0, TOP)).map((i) => {
              const plan = plans[i.key];
              const rank = issues.indexOf(i) + 1;
              const counts = monthly.get(i.key) ?? [];
              const recent = [...i.ticketIds].reverse().slice(0, 6);
              return (
                <li
                  key={i.key}
                  className={`issue ${plan === 'dismissed' ? 'dismissed' : ''}`}
                  data-issue={i.key}
                >
                  <span className="issue-rank" aria-hidden="true">
                    {rank}
                  </span>
                  <div>
                    <h3>{i.label}</h3>
                    <div className="issue-tags">
                      <span className="pill">{CATEGORY_BY_ID[i.category].label}</span>
                      <span className={`pill ${KIND_TONE[i.kind]}`}>{AUTOMATION[i.kind].label}</span>
                      {i.kbCandidate && <span className="pill amber">Knowledge article candidate</span>}
                      {plan && <span className="pill good">{PLAN_LABEL[plan]}</span>}
                    </div>
                    <p>{i.why}</p>
                    <p className="suggest">{i.suggestion}</p>
                    <p className="meta mt">
                      {fmtNumber(i.count)} tickets ({fmtNumber(Math.round(i.perYear))} a year),{' '}
                      {Math.round(i.avgWorkMinutes)} minutes hands-on each. Most common outcome:{' '}
                      {RESOLUTION_LABEL[i.topResolution.code].toLowerCase()} (
                      {Math.round(i.topResolution.share * 100)}%).
                    </p>
                    <div className="issue-actions">
                      <Sparkline values={counts} label={`Tickets per month: ${counts.join(', ')}`} />
                      {plan !== 'planned' && plan !== 'done' && (
                        <button
                          type="button"
                          className="btn btn-small"
                          onClick={() =>
                            void run((db) => setPlan(db, i.key, 'planned'), 'Added to the plan.')
                          }
                        >
                          Plan it
                        </button>
                      )}
                      {plan === 'planned' && (
                        <button
                          type="button"
                          className="btn btn-small"
                          onClick={() => void run((db) => setPlan(db, i.key, 'done'), 'Marked as shipped.')}
                        >
                          Mark shipped
                        </button>
                      )}
                      {plan !== 'dismissed' && (
                        <button
                          type="button"
                          className="btn btn-small"
                          onClick={() => void run((db) => setPlan(db, i.key, 'dismissed'))}
                        >
                          Dismiss
                        </button>
                      )}
                      {plan && (
                        <button
                          type="button"
                          className="btn btn-small"
                          onClick={() => void run((db) => setPlan(db, i.key, null))}
                        >
                          Undo
                        </button>
                      )}
                    </div>
                    <details className="mt">
                      <summary>Latest tickets in this group</summary>
                      <ul className="rows">
                        {recent.map((id) => {
                          const f = factsById.get(id);
                          return (
                            <li key={id}>
                              <Link to={`/tickets/${id}`}>
                                <span className="mono">{id}</span> {f?.ticket.title}
                              </Link>
                              <span className="meta"> {f?.ticket.resolution?.note ?? 'Open'}</span>
                            </li>
                          );
                        })}
                      </ul>
                    </details>
                  </div>
                  <div className="issue-figure">
                    <Led
                      value={i.hoursSavedPerYear.toFixed(0)}
                      label={`${Math.round(i.hoursSavedPerYear)} hours a year`}
                      digits={3}
                    />
                    <small>hours a year back</small>
                    <small>at {Math.round(AUTOMATION[i.kind].deflection * 100)}% deflection</small>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
        {visible.length > TOP && (
          <p className="mt">
            <button
              type="button"
              className="btn"
              onClick={() => setShowAll((s) => !s)}
              aria-expanded={showAll}
            >
              {showAll ? `Show the top ${TOP} only` : `Show all ${visible.length}`}
            </button>
          </p>
        )}
      </Panel>

      <div className="callout mt">
        How it works: titles are reduced to keywords (synonyms folded, place names, numbers and names
        removed), and tickets in the same category join a group when they share most of its keywords. Hours
        saved = tickets a year x average hands-on minutes x the share that kind of fix usually removes
        (self-service 70%, scripted fix 80%, request workflow 50%, knowledge article 40%, problem record 30%).
        Details on <Link to="/method">Method and data</Link>.
      </div>
    </>
  );
}
