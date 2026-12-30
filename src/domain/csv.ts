import { isoLocal, parseLocal } from './time';
import {
  AGENTS,
  CATEGORIES,
  CHANNELS,
  DEPARTMENTS,
  LOCATIONS,
  PRIORITIES,
  RESOLUTION_LABEL,
  type CategoryId,
  type Channel,
  type Department,
  type Location,
  type ResolutionCode,
  type Ticket,
  type TicketEvent,
} from './types';

/**
 * Quotes a CSV cell and guards against formula injection: a cell starting with =, +, -, @, tab or
 * carriage return gets a leading apostrophe so spreadsheet apps treat it as text.
 */
export function csvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return '';
  let s = String(value);
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(
  header: readonly string[],
  rows: readonly (readonly (string | number | boolean | null)[])[],
): string {
  return [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

/** RFC 4180 parser: quoted fields, doubled quotes, CRLF or LF, a trailing newline is optional. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let i = 0;
  const src = text.replace(/^\uFEFF/, '');
  while (i < src.length) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        quoted = false;
        i++;
        continue;
      }
      field += ch;
      i++;
      continue;
    }
    if (ch === '"' && field === '') {
      quoted = true;
      i++;
    } else if (ch === ',') {
      row.push(field);
      field = '';
      i++;
    } else if (ch === '\r' || ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      i += ch === '\r' && src[i + 1] === '\n' ? 2 : 1;
    } else {
      field += ch;
      i++;
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => !(r.length === 1 && r[0] === ''));
}

export const TICKET_COLUMNS = [
  'id',
  'title',
  'category',
  'channel',
  'priority',
  'requester',
  'department',
  'location',
  'assignee',
  'created',
  'first_response',
  'waiting_periods',
  'first_resolved',
  'reopened',
  'resolved',
  'contacts',
  'escalated',
  'resolution_code',
  'resolution_note',
  'work_minutes',
] as const;

const agentName = (id: string) => AGENTS.find((a) => a.id === id)?.name ?? id;

/**
 * One row per ticket. Times are Eastern, "YYYY-MM-DD HH:MM". Waiting periods are
 * "start/end" pairs separated by semicolons (an open period has no end). A ticket reopened more
 * than once keeps its first reopen only; the demo data never reopens twice.
 */
export function ticketsToCsv(tickets: readonly Ticket[]): string {
  const rows = tickets.map((t) => {
    const at = (type: TicketEvent['type']) => t.events.find((e) => e.type === type)?.at ?? null;
    const resolvedAll = t.events.filter((e) => e.type === 'resolved');
    const reopened = at('reopened');
    const lastResolved = resolvedAll[resolvedAll.length - 1]?.at ?? null;
    const finalResolved =
      lastResolved !== null && (reopened === null || lastResolved > reopened) ? lastResolved : null;
    const firstResponse =
      t.events.find((e) => e.by !== 'requester' && e.type !== 'created' && e.type !== 'reopened')?.at ?? null;
    const waits: string[] = [];
    let open: number | null = null;
    for (const e of t.events) {
      if (e.type === 'waiting' && open === null) open = e.at;
      else if ((e.type === 'resumed' || e.type === 'resolved') && open !== null) {
        waits.push(`${isoLocal(open)}/${isoLocal(e.at)}`);
        open = null;
      }
    }
    if (open !== null) waits.push(`${isoLocal(open)}/`);
    const f = (n: number | null) => (n === null ? '' : isoLocal(n));
    return [
      t.id,
      t.title,
      CATEGORIES.find((c) => c.id === t.category)!.label,
      CHANNELS.find((c) => c.id === t.channel)!.label,
      t.priority,
      t.requester,
      t.department,
      t.location,
      agentName(t.assignee),
      f(t.events[0]?.at ?? null),
      f(firstResponse),
      waits.join(';'),
      f(resolvedAll[0]?.at ?? null),
      f(reopened),
      f(finalResolved),
      t.contacts,
      t.escalated ? 'yes' : 'no',
      t.resolution?.code ?? '',
      t.resolution?.note ?? '',
      t.workMinutes,
    ];
  });
  return toCsv(TICKET_COLUMNS, rows);
}

export interface ImportResult {
  tickets: Ticket[];
  errors: string[];
}

function lookup<T extends string>(value: string, options: readonly { id: T; label: string }[]): T | null {
  const v = value.trim().toLowerCase();
  return options.find((o) => o.id.toLowerCase() === v || o.label.toLowerCase() === v)?.id ?? null;
}

/**
 * Reads tickets from CSV in the export format. Rows with problems are skipped and reported with
 * their line number; the rest are imported. Event order is rebuilt from the timestamps and checked.
 */
export function ticketsFromCsv(text: string, maxRows = 20_000): ImportResult {
  const rows = parseCsv(text);
  const errors: string[] = [];
  if (rows.length === 0) return { tickets: [], errors: ['The file is empty.'] };
  const header = rows[0]!.map((h) => h.trim().toLowerCase());
  const col = new Map(header.map((h, i) => [h, i]));
  const required = ['id', 'title', 'category', 'priority', 'created'];
  const missing = required.filter((r) => !col.has(r));
  if (missing.length)
    return {
      tickets: [],
      errors: [`Missing column${missing.length > 1 ? 's' : ''}: ${missing.join(', ')}.`],
    };
  if (rows.length - 1 > maxRows) return { tickets: [], errors: [`Too many rows: the limit is ${maxRows}.`] };

  const tickets: Ticket[] = [];
  const seen = new Set<string>();
  const agentOptions = AGENTS.map((a) => ({ id: a.id, label: a.name }));
  const resOptions = (Object.keys(RESOLUTION_LABEL) as ResolutionCode[]).map((k) => ({
    id: k,
    label: RESOLUTION_LABEL[k],
  }));

  rows.slice(1).forEach((r, i) => {
    const line = i + 2;
    const get = (name: string) => (col.has(name) ? (r[col.get(name)!] ?? '').trim() : '');
    const problems: string[] = [];
    const id = get('id');
    if (!id) problems.push('no id');
    else if (seen.has(id)) problems.push(`duplicate id ${id}`);
    const title = get('title');
    if (!title) problems.push('no title');
    const category = lookup<CategoryId>(
      get('category'),
      CATEGORIES.map((c) => ({ id: c.id, label: c.label })),
    );
    if (!category) problems.push(`unknown category "${get('category')}"`);
    const channel = get('channel') ? lookup<Channel>(get('channel'), CHANNELS) : 'email';
    if (!channel) problems.push(`unknown channel "${get('channel')}"`);
    const priority = PRIORITIES.find((p) => p === get('priority').toUpperCase()) ?? null;
    if (!priority) problems.push(`priority must be P1 to P4`);
    const department =
      (DEPARTMENTS as readonly string[]).find((d) => d.toLowerCase() === get('department').toLowerCase()) ??
      'Clinical';
    const location =
      (LOCATIONS as readonly string[]).find((d) => d.toLowerCase() === get('location').toLowerCase()) ??
      'Asheville';
    const assignee = get('assignee')
      ? (lookup(get('assignee'), agentOptions) ?? get('assignee'))
      : AGENTS[0]!.id;

    const time = (name: string): number | null | undefined => {
      const v = get(name);
      if (!v) return null;
      const t = parseLocal(v);
      if (t === null) {
        problems.push(`${name} "${v}" is not YYYY-MM-DD HH:MM`);
        return undefined;
      }
      return t;
    };
    const created = time('created');
    if (created === null) problems.push('no created time');
    const firstResponse = time('first_response');
    const firstResolved = time('first_resolved');
    const reopened = time('reopened');
    const resolved = time('resolved');

    const waits: [number, number | null][] = [];
    for (const part of get('waiting_periods')
      .split(';')
      .filter((s) => s.trim())) {
      const [a, b] = part.split('/');
      const s = parseLocal(a ?? '');
      const e = b && b.trim() ? parseLocal(b) : null;
      if (s === null || (b && b.trim() && e === null)) problems.push(`waiting period "${part}" is malformed`);
      else waits.push([s, e]);
    }

    const events: TicketEvent[] = [];
    if (typeof created === 'number') {
      const by = assignee;
      events.push({ at: created, type: 'created', by: 'requester' });
      if (typeof firstResponse === 'number') events.push({ at: firstResponse, type: 'responded', by });
      for (const [s, e] of waits) {
        events.push({ at: s, type: 'waiting', by });
        if (e !== null) events.push({ at: e, type: 'resumed', by: 'requester' });
      }
      const fr = typeof firstResolved === 'number' ? firstResolved : null;
      const ro = typeof reopened === 'number' ? reopened : null;
      const rs = typeof resolved === 'number' ? resolved : null;
      if (ro !== null) {
        if (fr === null) problems.push('reopened without first_resolved');
        else events.push({ at: fr, type: 'resolved', by });
        events.push({ at: ro, type: 'reopened', by: 'requester' });
        if (rs !== null) events.push({ at: rs, type: 'resolved', by });
      } else if (rs !== null || fr !== null) {
        events.push({ at: (rs ?? fr)!, type: 'resolved', by });
      }
      const sorted = [...events].sort((a, b) => a.at - b.at);
      if (sorted.some((e, k) => e !== events[k] && e.at !== events[k]!.at))
        problems.push('times are out of order');
      if (events.some((e) => e.at < created)) problems.push('an event is before created');
    }

    const contacts = get('contacts') ? Number(get('contacts')) : 1;
    if (!Number.isInteger(contacts) || contacts < 0) problems.push('contacts must be a whole number');
    const work = get('work_minutes') ? Number(get('work_minutes')) : 15;
    if (!Number.isFinite(work) || work < 0) problems.push('work_minutes must be a number');
    const resCode = get('resolution_code')
      ? lookup<ResolutionCode>(get('resolution_code'), resOptions)
      : null;
    if (get('resolution_code') && !resCode)
      problems.push(`unknown resolution_code "${get('resolution_code')}"`);

    if (problems.length) {
      errors.push(`Line ${line}: ${problems.join('; ')}.`);
      return;
    }
    seen.add(id);
    tickets.push({
      id,
      title,
      category: category!,
      channel: channel!,
      priority: priority!,
      requester: get('requester') || 'Unknown',
      department: department as Department,
      location: location as Location,
      assignee,
      events,
      contacts,
      escalated: /^(yes|true|1)$/i.test(get('escalated')),
      resolution: resCode
        ? { code: resCode, note: get('resolution_note') }
        : events.some((e) => e.type === 'resolved')
          ? { code: 'fixed', note: get('resolution_note') }
          : null,
      workMinutes: work,
    });
  });
  return { tickets, errors };
}
