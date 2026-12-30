import { CaretLeftIcon, CaretRightIcon, PlusIcon, TrashIcon } from '@phosphor-icons/react';
import { useMemo, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useStore } from '../app/store';
import { saveWorkLog } from '../data/repo';
import { buildEodDay, formatEod, formatWeek, workWeek } from '../domain/eod';
import { lifecycle } from '../domain/sla';
import { isDayKey } from '../domain/periods';
import { addDays, dayKey, dayStartUtc, longDay, shortDay, weekdayOf } from '../domain/time';
import { CopyButton, PageHead, Panel } from '../ui/kit';
import { ReportTabs } from './ReportTabs';

const EVENT_WORDS: Record<string, string> = {
  created: 'logged',
  responded: 'replied',
  note: 'worked',
  waiting: 'asked for info',
  resolved: 'resolved',
  reopened: 'reopened',
};

function stepWeekday(day: string, dir: 1 | -1): string {
  let d = addDays(day, dir);
  while (weekdayOf(d) === 0 || weekdayOf(d) === 6) d = addDays(d, dir);
  return d;
}

function WorkEditor({ who, day }: { who: string; day: string }) {
  const { workLogs, run } = useStore();
  const log = workLogs.find((l) => l.key === `${who}:${day}`);
  const [endpoint, setEndpoint] = useState(String(log?.endpointItems ?? 0));
  const [items, setItems] = useState<string[]>(log?.items.length ? log.items : ['']);
  const [error, setError] = useState<string | null>(null);
  const saved = log ?? { endpointItems: 0, items: [] };
  const dirty =
    Number(endpoint) !== saved.endpointItems ||
    items.filter((i) => i.trim()).join('\n') !== saved.items.join('\n');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const n = Number(endpoint);
    if (!/^\d{1,3}$/.test(endpoint.trim())) {
      setError('Endpoint items must be a whole number from 0 to 999.');
      return;
    }
    setError(null);
    await run((db) => saveWorkLog(db, who, day, n, items), 'Saved. The message is updated.');
  };

  return (
    <form onSubmit={submit} className="stack" aria-label="Other work for this day" noValidate>
      <label className="field">
        <span>Endpoint items</span>
        <input
          inputMode="numeric"
          value={endpoint}
          onChange={(e) => setEndpoint(e.target.value)}
          aria-describedby="endpoint-hint"
          aria-invalid={error ? true : undefined}
        />
        <small className="hint" id="endpoint-hint">
          Devices patched, enrolled, imaged, swapped or retired today.
        </small>
      </label>
      <div className="field">
        <span id="items-label">Other work, one short line each</span>
        <ul className="items-editor" aria-labelledby="items-label">
          {items.map((it, i) => (
            <li key={i}>
              <input
                value={it}
                maxLength={140}
                aria-label={`Item ${i + 1}`}
                placeholder="For example: vendor call with ChartWell about the lab interface"
                onChange={(e) => setItems((xs) => xs.map((x, k) => (k === i ? e.target.value : x)))}
              />
              <button
                type="button"
                className="btn btn-icon"
                aria-label={`Remove item ${i + 1}`}
                onClick={() => setItems((xs) => (xs.length === 1 ? [''] : xs.filter((_, k) => k !== i)))}
              >
                <TrashIcon aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      </div>
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
      <div className="page-tools">
        <button
          type="button"
          className="btn"
          onClick={() => setItems((xs) => [...xs, ''])}
          disabled={items.length >= 12}
        >
          <PlusIcon weight="bold" aria-hidden="true" />
          Add item
        </button>
        <button type="submit" className="btn btn-primary" disabled={!dirty}>
          Save
        </button>
        {dirty && <span className="hint">Unsaved changes</span>}
      </div>
    </form>
  );
}

export function Eod() {
  const { cal, worked, workLogs, agents, dataset, factsById } = useStore();
  const [params, setParams] = useSearchParams();
  const lastWorkday =
    weekdayOf(dataset.lastDay) === 0 || weekdayOf(dataset.lastDay) === 6
      ? stepWeekday(dataset.lastDay, -1)
      : dataset.lastDay;
  const dayParam = params.get('day') ?? '';
  const day =
    isDayKey(dayParam) && dayParam >= dataset.firstDay && dayParam <= dataset.lastDay
      ? dayParam
      : lastWorkday;
  const whoParam = params.get('who') ?? agents[0]!.id;
  const who = whoParam === 'all' || agents.some((a) => a.id === whoParam) ? whoParam : agents[0]!.id;
  const view = params.get('view') === 'week' ? 'week' : 'day';
  const agent = who === 'all' ? null : who;
  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    next.set(k, v);
    setParams(next, { replace: true });
  };

  const today = useMemo(
    () => buildEodDay(cal, worked, workLogs, agent, day),
    [cal, worked, workLogs, agent, day],
  );
  const week = useMemo(
    () =>
      workWeek(day)
        .filter((d) => d <= dataset.lastDay)
        .map((d) => buildEodDay(cal, worked, workLogs, agent, d)),
    [cal, worked, workLogs, agent, day, dataset.lastDay],
  );
  const text = view === 'day' ? formatEod(today) : formatWeek(week);

  const ticketsToday = useMemo(() => {
    const ids = [...(worked.get(`${agent ?? '*'}:${day}`) ?? [])];
    const end = dayStartUtc(addDays(day, 1));
    return ids
      .map((id) => factsById.get(id)!)
      .filter(Boolean)
      .map((f) => {
        const acts = f.ticket.events
          .filter(
            (e) =>
              dayKey(e.at) === day &&
              e.by !== 'requester' &&
              e.by !== 'system' &&
              (agent === null || e.by === agent),
          )
          .map((e) => EVENT_WORDS[e.type] ?? e.type);
        const lc = lifecycle(f.ticket, Math.min(end, dataset.asOf));
        return { f, acts: [...new Set(acts)], state: lc.state, reopened: lc.reopens > 0 };
      })
      .sort((a, b) => a.f.ticket.id.localeCompare(b.f.ticket.id));
  }, [worked, agent, day, factsById, dataset.asOf]);

  const personName = agent === null ? 'Whole desk' : (agents.find((a) => a.id === agent)?.name ?? agent);

  return (
    <>
      <PageHead
        title="Reports"
        lede="The daily EOD message for the team chat, the week stacked Monday to Friday, and the leadership report."
      />
      <ReportTabs />
      <div className="filters" role="group" aria-label="EOD options">
        <label className="field">
          <span>Person</span>
          <select value={who} onChange={(e) => set('who', e.target.value)}>
            {agents.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
            <option value="all">Whole desk</option>
          </select>
        </label>
        <label className="field">
          <span>Day</span>
          <input
            type="date"
            value={day}
            min={dataset.firstDay}
            max={dataset.lastDay}
            onChange={(e) => e.target.value && set('day', e.target.value)}
          />
        </label>
        <div className="page-tools">
          <button
            type="button"
            className="btn btn-icon"
            aria-label="Previous working day"
            onClick={() => set('day', stepWeekday(day, -1))}
            disabled={day <= dataset.firstDay}
          >
            <CaretLeftIcon weight="bold" aria-hidden="true" />
          </button>
          <button
            type="button"
            className="btn btn-icon"
            aria-label="Next working day"
            onClick={() => set('day', stepWeekday(day, 1))}
            disabled={stepWeekday(day, 1) > dataset.lastDay}
          >
            <CaretRightIcon weight="bold" aria-hidden="true" />
          </button>
        </div>
        <div className="seg" role="group" aria-label="Message">
          <button type="button" aria-pressed={view === 'day'} onClick={() => set('view', 'day')}>
            Day
          </button>
          <button type="button" aria-pressed={view === 'week'} onClick={() => set('view', 'week')}>
            Week
          </button>
        </div>
      </div>

      <div className="grid grid-2">
        <Panel
          title={view === 'day' ? `EOD for ${shortDay(day)}` : `Week of ${longDay(workWeek(day)[0]!)}`}
          sub={`${personName}. Paste it into the team chat as it is: *bold* and - bullets render there.`}
          action={<CopyButton text={text} label={view === 'day' ? 'Copy EOD' : 'Copy week'} />}
          testId="eod-panel"
        >
          <pre className="chat" data-testid="eod-text">
            {text}
          </pre>
          <p className="hint mt">
            Support counts tickets {personName === 'Whole desk' ? 'the desk' : 'this person'} worked that day:
            any reply, note, request for information or resolution, solved or not.
          </p>
        </Panel>

        {view === 'day' ? (
          <Panel
            title="Other work"
            sub={
              agent === null
                ? 'Pick a person to edit their day.'
                : `What else ${personName.split(' ')[0]} did on ${shortDay(day)}. Saved in this browser.`
            }
          >
            {agent === null ? (
              <p className="hint">
                The whole-desk message adds up everyone&apos;s endpoint items and lists everyone&apos;s other
                work.
              </p>
            ) : (
              <WorkEditor key={`${agent}:${day}`} who={agent} day={day} />
            )}
          </Panel>
        ) : (
          <Panel
            title="The week in numbers"
            sub="Monday to Friday. Saturday clinic work shows in the daily view."
          >
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Day</th>
                    <th className="num">Support</th>
                    <th className="num">Endpoint items</th>
                    <th className="num">Other items</th>
                  </tr>
                </thead>
                <tbody>
                  {week.map((d) => (
                    <tr key={d.day}>
                      <td>
                        <button
                          type="button"
                          className="btn-link"
                          onClick={() =>
                            setParams(new URLSearchParams({ day: d.day, who, view: 'day' }), {
                              replace: true,
                            })
                          }
                        >
                          {shortDay(d.day)}
                        </button>
                        {d.closed && <span className="meta"> {d.closed}</span>}
                      </td>
                      <td className="num">{d.support}</td>
                      <td className="num">{d.endpointItems}</td>
                      <td className="num">{d.items.length}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        )}
      </div>

      {view === 'day' && (
        <Panel
          title={`Tickets worked: ${ticketsToday.length}`}
          sub="The tickets behind the Support number, with what was done that day and where each one stood at the end of it."
          className="mt"
        >
          {ticketsToday.length === 0 ? (
            <p className="hint">
              {cal.holidays.has(day)
                ? `Clinics closed: ${cal.holidays.get(day)}.`
                : 'No tickets worked on this day.'}
            </p>
          ) : (
            <div className="table-wrap">
              <table data-testid="worked-table">
                <thead>
                  <tr>
                    <th>Ticket</th>
                    <th>Title</th>
                    <th>Done that day</th>
                    <th>At end of day</th>
                  </tr>
                </thead>
                <tbody>
                  {ticketsToday.map(({ f, acts, state, reopened }) => (
                    <tr key={f.ticket.id}>
                      <td>
                        <Link to={`/tickets/${f.ticket.id}`} className="mono">
                          {f.ticket.id}
                        </Link>
                      </td>
                      <td>{f.ticket.title}</td>
                      <td>{acts.join(', ')}</td>
                      <td>
                        {state === 'resolved'
                          ? 'Resolved'
                          : state === 'waiting'
                            ? 'Waiting on requester'
                            : reopened
                              ? 'Reopened by requester'
                              : 'Open'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      )}
    </>
  );
}
