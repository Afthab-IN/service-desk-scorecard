import { DownloadSimpleIcon } from '@phosphor-icons/react';
import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useStore } from '../app/store';
import { ticketsToCsv } from '../domain/csv';
import { formatDuration } from '../domain/sla';
import { stamp } from '../domain/time';
import {
  CATEGORIES,
  CATEGORY_BY_ID,
  CHANNELS,
  DEPARTMENTS,
  PRIORITIES,
  type CategoryId,
} from '../domain/types';
import { Empty, PageHead, PriorityPill, download } from '../ui/kit';

const PAGE = 50;

const STATES = [
  ['', 'Any state'],
  ['open', 'Open'],
  ['waiting', 'Waiting on requester'],
  ['resolved', 'Resolved'],
  ['breached', 'Missed resolution SLA'],
  ['reopened', 'Reopened'],
  ['after', 'Arrived after hours'],
] as const;

export function Tickets() {
  const { facts, agents } = useStore();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const cat = params.get('cat') ?? '';
  const pri = params.get('pri') ?? '';
  const ch = params.get('ch') ?? '';
  const dept = params.get('dept') ?? '';
  const who = params.get('who') ?? '';
  const state = params.get('state') ?? '';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    if (k !== 'page') next.delete('page');
    setParams(next, { replace: true });
  };

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return facts
      .filter((f) => {
        const t = f.ticket;
        if (cat && t.category !== cat) return false;
        if (pri && t.priority !== pri) return false;
        if (ch && t.channel !== ch) return false;
        if (dept && t.department !== dept) return false;
        if (who && t.assignee !== who) return false;
        if (state === 'open' && f.lc.state !== 'open') return false;
        if (state === 'waiting' && f.lc.state !== 'waiting') return false;
        if (state === 'resolved' && f.lc.state !== 'resolved') return false;
        if (state === 'breached' && f.resolve.state !== 'breached') return false;
        if (state === 'reopened' && !f.reopened) return false;
        if (state === 'after' && !f.afterHours) return false;
        if (needle && !`${t.id} ${t.title} ${t.requester} ${t.location}`.toLowerCase().includes(needle))
          return false;
        return true;
      })
      .sort((a, b) => b.created - a.created);
  }, [facts, q, cat, pri, ch, dept, who, state]);

  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const cur = Math.min(page, pages);
  const shown = rows.slice((cur - 1) * PAGE, cur * PAGE);
  const filtered = Boolean(q || cat || pri || ch || dept || who || state);

  return (
    <>
      <PageHead
        title="Tickets"
        lede="Every ticket in the data set, newest first. Open one to see its timeline and how its SLA clock ran."
      >
        <button
          type="button"
          className="btn"
          onClick={() =>
            download(
              filtered ? 'tickets-filtered.csv' : 'tickets.csv',
              ticketsToCsv(rows.map((r) => r.ticket)),
            )
          }
        >
          <DownloadSimpleIcon weight="bold" aria-hidden="true" />
          Export {filtered ? `${rows.length} shown` : 'all'} as CSV
        </button>
      </PageHead>

      <form
        className="filters"
        role="search"
        aria-label="Filter tickets"
        onSubmit={(e) => e.preventDefault()}
      >
        <label className="field grow">
          <span>Search</span>
          <input
            type="search"
            value={q}
            placeholder="Ticket, title, person or clinic"
            onChange={(e) => set('q', e.target.value)}
          />
        </label>
        <label className="field">
          <span>Category</span>
          <select value={cat} onChange={(e) => set('cat', e.target.value)}>
            <option value="">All</option>
            {CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Priority</span>
          <select value={pri} onChange={(e) => set('pri', e.target.value)}>
            <option value="">All</option>
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Channel</span>
          <select value={ch} onChange={(e) => set('ch', e.target.value)}>
            <option value="">All</option>
            {CHANNELS.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Department</span>
          <select value={dept} onChange={(e) => set('dept', e.target.value)}>
            <option value="">All</option>
            {DEPARTMENTS.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Assignee</span>
          <select value={who} onChange={(e) => set('who', e.target.value)}>
            <option value="">Anyone</option>
            {agents.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>State</span>
          <select value={state} onChange={(e) => set('state', e.target.value)}>
            {STATES.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
        {filtered && (
          <button
            type="button"
            className="btn"
            onClick={() => setParams(new URLSearchParams(), { replace: true })}
          >
            Clear filters
          </button>
        )}
      </form>

      <p className="hint" role="status">
        {rows.length === 0
          ? 'No tickets match.'
          : `${rows.length.toLocaleString('en-US')} ticket${rows.length === 1 ? '' : 's'}, page ${cur} of ${pages}.`}
      </p>

      {rows.length === 0 ? (
        <Empty title="No tickets match these filters">
          <p>Clear a filter or two to see more.</p>
        </Empty>
      ) : (
        <div className="table-wrap panel flush">
          <table data-testid="tickets-table">
            <thead>
              <tr>
                <th>Ticket</th>
                <th>Title</th>
                <th>Category</th>
                <th>Priority</th>
                <th>Opened</th>
                <th>Department</th>
                <th className="num">Resolve clock</th>
                <th>SLA</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((f) => (
                <tr key={f.ticket.id}>
                  <td>
                    <Link to={`/tickets/${f.ticket.id}`} className="mono">
                      {f.ticket.id}
                    </Link>
                  </td>
                  <td>{f.ticket.title}</td>
                  <td>{CATEGORY_BY_ID[f.ticket.category as CategoryId].label}</td>
                  <td>
                    <PriorityPill p={f.ticket.priority} />
                  </td>
                  <td className="nowrap">{stamp(f.created)}</td>
                  <td>{f.ticket.department}</td>
                  <td className="num">{formatDuration(f.resolve.elapsedMs)}</td>
                  <td>
                    <SlaPill state={f.resolve.state} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {pages > 1 && (
        <nav className="pager" aria-label="Pages">
          <button
            type="button"
            className="btn btn-small"
            disabled={cur <= 1}
            onClick={() => set('page', String(cur - 1))}
          >
            Previous
          </button>
          <span>
            Page {cur} of {pages}
          </span>
          <button
            type="button"
            className="btn btn-small"
            disabled={cur >= pages}
            onClick={() => set('page', String(cur + 1))}
          >
            Next
          </button>
        </nav>
      )}
    </>
  );
}

export function SlaPill({ state }: { state: string }) {
  const map: Record<string, [string, string]> = {
    met: ['Met', 'good'],
    breached: ['Missed', 'bad'],
    running: ['Running', 'amber'],
    paused: ['Paused', 'sky'],
    pending: ['Pending', 'amber'],
  };
  const [label, tone] = map[state] ?? [state, ''];
  return <span className={`pill ${tone}`}>{label}</span>;
}
