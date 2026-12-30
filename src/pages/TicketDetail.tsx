import { ArrowLeftIcon } from '@phosphor-icons/react';
import { useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useStore } from '../app/store';
import { isAfterHours } from '../domain/calendar';
import {
  SLA_POLICY,
  clockMs,
  describeTarget,
  formatDuration,
  type Interval,
  type SlaResult,
} from '../domain/sla';
import { stamp } from '../domain/time';
import { AGENTS, CATEGORY_BY_ID, PRIORITY_LABEL, RESOLUTION_LABEL } from '../domain/types';
import { Empty, PageHead, Panel, PriorityPill } from '../ui/kit';
import { SlaPill } from './Tickets';

const EVENT_LABEL: Record<string, string> = {
  created: 'Ticket logged',
  responded: 'First reply',
  note: 'Work note',
  waiting: 'Waiting on requester',
  resumed: 'Requester replied, clock restarts',
  resolved: 'Resolved',
  reopened: 'Reopened by requester',
};

function who(by: string): string {
  if (by === 'requester') return 'Requester';
  if (by === 'system') return 'System';
  return AGENTS.find((a) => a.id === by)?.name ?? by;
}

function SlaFacts({ title, r, note }: { title: string; r: SlaResult; note: string }) {
  const pct = Math.min(100, (r.elapsedMs / Math.max(1, r.targetMs)) * 100);
  return (
    <div className="stack-tight">
      <div className="row-line">
        <strong>{title}</strong>
        <SlaPill state={r.state} />
      </div>
      <div
        className="sla-meter"
        role="meter"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(pct)}
        aria-label={`${title}: share of target used`}
      >
        <span className={`fill ${r.state === 'breached' ? 'under' : ''}`} style={{ width: `${pct}%` }} />
      </div>
      <p className="meta">
        {formatDuration(r.elapsedMs)} used of {formatDuration(r.targetMs)}. {note}
        {r.breachedAt
          ? ` Target passed ${stamp(r.breachedAt)}.`
          : r.dueAt && r.state !== 'met'
            ? ` Due ${stamp(r.dueAt)} if nothing pauses it.`
            : ''}
      </p>
    </div>
  );
}

export function TicketDetail() {
  const { id = '' } = useParams();
  const { factsById, cal, dataset } = useStore();
  const f = factsById.get(id);

  const segments = useMemo(() => {
    if (!f) return [];
    const clock = SLA_POLICY[f.ticket.priority].clock;
    const seg = (kind: 'run' | 'pause', [a, b]: Interval) => {
      const end = Math.min(b ?? dataset.asOf, dataset.asOf);
      return { kind, a, end, open: b === null, ms: clockMs(cal, clock, a, end), wall: end - a };
    };
    return [...f.lc.running.map((i) => seg('run', i)), ...f.lc.paused.map((i) => seg('pause', i))].sort(
      (x, y) => x.a - y.a,
    );
  }, [f, cal, dataset.asOf]);

  if (!f)
    return (
      <>
        <PageHead title="Ticket not found" />
        <Empty title={`There is no ticket ${id}`}>
          <p>
            It may have come from data that was reset. <Link to="/tickets">Back to tickets</Link>
          </p>
        </Empty>
      </>
    );

  const t = f.ticket;
  const clock = SLA_POLICY[t.priority].clock;
  const totalWall = segments.reduce((s, x) => s + x.wall, 0) || 1;

  return (
    <>
      <p className="no-print">
        <Link to="/tickets" className="back">
          <ArrowLeftIcon aria-hidden="true" /> All tickets
        </Link>
      </p>
      <PageHead
        title={`${t.id}: ${t.title}`}
        lede={`${CATEGORY_BY_ID[t.category].label}, ${t.department}, ${t.location}`}
      />

      <div className="grid grid-2">
        <Panel title="Ticket">
          <dl className="facts">
            <dt>Priority</dt>
            <dd>
              <PriorityPill p={t.priority} /> {PRIORITY_LABEL[t.priority]}: {describeTarget(t.priority)}
            </dd>
            <dt>Requester</dt>
            <dd>
              {t.requester}, {t.department}
            </dd>
            <dt>Channel</dt>
            <dd>
              {t.channel === 'walkup'
                ? 'Walk-up'
                : t.channel === 'remote'
                  ? 'Remote session'
                  : t.channel === 'chat'
                    ? 'Chat'
                    : 'Email'}
            </dd>
            <dt>Assignee</dt>
            <dd>{who(t.assignee)}</dd>
            <dt>Opened</dt>
            <dd>
              {stamp(f.created)} Eastern{f.afterHours ? ', after clinic hours' : ''}
            </dd>
            <dt>Contacts</dt>
            <dd>
              {t.contacts}
              {t.escalated ? ', escalated to a vendor or second line' : ''}
            </dd>
            <dt>First contact fix</dt>
            <dd>
              {CATEGORY_BY_ID[t.category].type === 'request'
                ? 'Not counted (service request)'
                : f.fcr === null
                  ? 'Not decided yet'
                  : f.fcr
                    ? 'Yes'
                    : 'No'}
            </dd>
            <dt>Outcome</dt>
            <dd>
              {t.resolution ? `${RESOLUTION_LABEL[t.resolution.code]}: ${t.resolution.note}` : 'Still open'}
            </dd>
            <dt>Hands-on time</dt>
            <dd>{t.workMinutes} minutes</dd>
          </dl>
        </Panel>

        <Panel
          title="SLA clocks"
          sub={
            clock === '24x7'
              ? 'Critical tickets run on a 24 hour clock.'
              : 'Clinic hours only: Mon to Fri 8:00 to 18:00, Sat 8:00 to 12:00, holidays closed.'
          }
        >
          <div className="stack">
            <SlaFacts title="First response" r={f.response} note="The response clock never pauses." />
            <SlaFacts
              title="Resolution"
              r={f.resolve}
              note="Paused while waiting on the requester and while resolved before a reopen."
            />
            <div>
              <p className="meta">Where the time went (wall clock, left to right):</p>
              <div
                className="clock-segs"
                role="img"
                aria-label={segments
                  .map((s) => `${s.kind === 'run' ? 'clock running' : 'paused'} ${formatDuration(s.ms)}`)
                  .join(', ')}
              >
                {segments.map((s, i) => (
                  <span
                    key={i}
                    className={s.kind}
                    style={{ flexGrow: Math.max(0.02, s.wall / totalWall) }}
                    title={`${s.kind === 'run' ? 'Running' : 'Paused'} ${stamp(s.a)} to ${s.open ? 'now' : stamp(s.end)}`}
                  />
                ))}
              </div>
              <div className="chart-legend">
                <span className="key">
                  <i className="run" aria-hidden="true" /> Clock running
                </span>
                <span className="key">
                  <i className="paused" aria-hidden="true" /> Paused
                </span>
              </div>
            </div>
          </div>
        </Panel>
      </div>

      <Panel title="Timeline" className="mt">
        <ol className="timeline" data-testid="timeline">
          {t.events.map((e, i) => (
            <li key={i} className={`ev ${e.type}`}>
              <span className="when">{stamp(e.at)}</span>
              <span className="what">
                <strong>{EVENT_LABEL[e.type] ?? e.type}</strong> by {who(e.by)}
                {isAfterHours(cal, e.at) && <span className="pill">after hours</span>}
              </span>
            </li>
          ))}
        </ol>
      </Panel>
    </>
  );
}
