import { DownloadSimpleIcon, UploadSimpleIcon } from '@phosphor-icons/react';
import { useRef, useState, type ChangeEvent } from 'react';
import { useStore } from '../app/store';
import { importTickets } from '../data/repo';
import { clinicHolidays } from '../domain/calendar';
import { TICKET_COLUMNS, ticketsFromCsv, ticketsToCsv, toCsv } from '../domain/csv';
import { SLA_POLICY } from '../domain/sla';
import { longDay, stamp } from '../domain/time';
import { PRIORITIES, PRIORITY_LABEL } from '../domain/types';
import { PageHead, Panel, download } from '../ui/kit';
import { ResetButton } from '../ui/Shell';

const MAX_BYTES = 8 * 1024 * 1024;

const TEMPLATE_ROW = [
  'INC-1001',
  'Cannot sign in to ChartWell after password change',
  'ehr',
  'chat',
  'P3',
  'Dana Whitfield',
  'Front Desk',
  'Durham',
  'ib',
  '2026-03-02 08:14',
  '2026-03-02 08:31',
  '2026-03-02 09:02/2026-03-02 10:15',
  '2026-03-02 10:40',
  '',
  '2026-03-02 10:40',
  1,
  'no',
  'fixed',
  'Cleared cached credentials and reset the ChartWell session',
  18,
];

function Definitions() {
  const rows: [string, string][] = [
    ['Tickets', 'Tickets created in the period, by the time they were logged (Eastern).'],
    [
      'Resolution SLA met',
      'Of the tickets whose resolution target was decided in the period, the share resolved inside it. A ticket is decided when it is resolved, or at the moment it passes its target while still open, so open breaches count and nothing counts twice.',
    ],
    ['Response SLA met', 'The same, for the first human reply. The response clock never pauses.'],
    [
      'Clinic hours',
      'Monday to Friday 8:00 to 18:00 and Saturday 8:00 to 12:00, Eastern, with US daylight saving handled. Closed Sundays and on the six clinic holidays. A holiday on a Sunday also closes the Monday after; one on a Saturday also closes the Friday before.',
    ],
    [
      'Paused clock',
      'The resolution clock stops while a ticket waits on the requester, and while it sits resolved before a reopen. Critical (P1) tickets use a 24 hour clock because the on-call phone is answered at night.',
    ],
    [
      'Median and 90th percentile',
      'Over tickets resolved in the period, in clinic hours with pauses removed. Percentiles use linear interpolation between closest ranks (Hyndman and Fan type 7, the same as Excel PERCENTILE.INC and the NumPy default). The median is the 50th percentile.',
    ],
    [
      'First contact resolution',
      'Resolved incidents fixed in one contact, with no escalation and no reopen. Service requests (new starters and leavers) are left out because they are never meant to close on first contact.',
    ],
    ['Reopen rate', 'Of the tickets first resolved in the period, the share later reopened.'],
    [
      'Backlog age',
      'Tickets open at the end of the period (or now), bucketed by calendar days since they were logged.',
    ],
    ['After hours', 'Tickets created outside clinic hours, holidays included.'],
    [
      'Recurring issues',
      'Titles are reduced to keywords: lower case, common phrases joined, synonyms folded, place names, numbers and filler words removed. Within a category, a ticket joins a group when it shares at least two keywords and 60% of the smaller keyword set with the group signature. New starter and leaver requests form one group each.',
    ],
    [
      'Hours saved',
      'Tickets a year x average hands-on minutes x the share the suggested fix usually removes: self-service 70%, scripted fix 80%, request workflow 50%, knowledge article 40%, problem record 30%. These are planning estimates, not promises.',
    ],
    [
      'EOD Support',
      'Tickets the person touched that day (a reply, a note, a request for information or a resolution), solved or not. Endpoint items and the other bullets come from the work log on the EOD page.',
    ],
  ];
  return (
    <dl className="facts wide">
      {rows.map(([k, v]) => (
        <div key={k} className="fact">
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Method() {
  const { tickets, workLogs, annotations, dataset, plans, run, notify } = useStore();
  const fileRef = useRef<HTMLInputElement>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const years = [...new Set([Number(dataset.firstDay.slice(0, 4)), Number(dataset.lastDay.slice(0, 4))])];

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrors([]);
    if (file.size > MAX_BYTES) {
      setErrors([`That file is ${(file.size / 1024 / 1024).toFixed(1)} MB. The limit is 8 MB.`]);
      return;
    }
    setBusy(true);
    try {
      const text = await file.text();
      const res = ticketsFromCsv(text);
      if (res.tickets.length === 0) {
        setErrors(res.errors.length ? res.errors : ['No tickets found in that file.']);
        return;
      }
      const ok = await run(
        (db) => importTickets(db, res.tickets, file.name),
        `Imported ${res.tickets.length} tickets from ${file.name}.${res.errors.length ? ` ${res.errors.length} rows were skipped.` : ''}`,
      );
      if (ok)
        setErrors(
          res.errors
            .slice(0, 20)
            .concat(res.errors.length > 20 ? [`And ${res.errors.length - 20} more.`] : []),
        );
    } catch (err) {
      notify(`Could not read that file: ${err instanceof Error ? err.message : String(err)}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const exportJson = () =>
    download(
      'service-desk-scorecard.json',
      JSON.stringify(
        { format: 'service-desk-scorecard', version: 1, dataset, plans, tickets, workLogs, annotations },
        null,
        2,
      ),
      'application/json',
    );

  return (
    <>
      <PageHead
        title="Method and data"
        lede="How each number is worked out, and how to bring your own tickets."
      />
      <div className="stack">
        <Panel title="Definitions">
          <Definitions />
        </Panel>

        <div className="grid grid-2">
          <Panel title="SLA policy" sub="Targets per priority. The goal is to meet them for 90% of tickets.">
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Priority</th>
                    <th className="num">First response</th>
                    <th className="num">Resolve</th>
                    <th>Clock</th>
                  </tr>
                </thead>
                <tbody>
                  {PRIORITIES.map((p) => {
                    const s = SLA_POLICY[p];
                    const f = (m: number) => (m < 60 ? `${m} min` : `${m / 60} h`);
                    return (
                      <tr key={p}>
                        <td>
                          {p} {PRIORITY_LABEL[p]}
                        </td>
                        <td className="num">{f(s.respond)}</td>
                        <td className="num">{f(s.resolve)}</td>
                        <td>{s.clock === '24x7' ? '24 hours, every day' : 'Clinic hours'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Panel>
          <Panel title="Clinic holidays" sub="Clinics closed all day. The SLA clock does not run.">
            <ul className="rows">
              {years.flatMap((y) =>
                clinicHolidays(y).map((h) => (
                  <li key={h.date} className="row-line">
                    <span>{h.name}</span>
                    <span className="meta">{longDay(h.date)}</span>
                  </li>
                )),
              )}
            </ul>
          </Panel>
        </div>

        <Panel
          title="Your data"
          sub={`Loaded: ${dataset.name}, ${tickets.length.toLocaleString('en-US')} tickets, snapshot ${stamp(dataset.asOf)} Eastern. Everything stays in this browser.`}
        >
          <div className="page-tools">
            <button
              type="button"
              className="btn"
              onClick={() => download('tickets.csv', ticketsToCsv(tickets))}
            >
              <DownloadSimpleIcon weight="bold" aria-hidden="true" />
              Export tickets CSV
            </button>
            <button type="button" className="btn" onClick={exportJson}>
              <DownloadSimpleIcon weight="bold" aria-hidden="true" />
              Export everything as JSON
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => download('ticket-template.csv', toCsv(TICKET_COLUMNS, [TEMPLATE_ROW]))}
            >
              <DownloadSimpleIcon weight="bold" aria-hidden="true" />
              CSV template
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => fileRef.current?.click()}
              disabled={busy}
              aria-describedby="import-hint"
            >
              <UploadSimpleIcon weight="bold" aria-hidden="true" />
              {busy ? 'Importing' : 'Import tickets CSV'}
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,text/csv"
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              onChange={onFile}
              data-testid="import-input"
            />
            <ResetButton />
          </div>
          <p className="hint mt" id="import-hint">
            Import replaces the tickets. Use the export columns (the template shows one row). Times are
            YYYY-MM-DD HH:MM Eastern; waiting periods are start/end pairs separated by semicolons. Rows with
            problems are skipped and listed here. Work logs and annotations are kept.
          </p>
          {errors.length > 0 && (
            <div className="callout bad mt" role="alert" data-testid="import-errors">
              <strong>Rows not imported</strong>
              <ul>
                {errors.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
            </div>
          )}
        </Panel>
      </div>
    </>
  );
}
