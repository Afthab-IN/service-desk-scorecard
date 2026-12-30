import { type ClinicCalendar } from './calendar';
import { addDays, dayKey, mondayOf, shortDay } from './time';
import type { Ticket, WorkLog } from './types';

/**
 * The daily end-of-day message, written for a team chat:
 *
 *   *EOD: Wed 14 Oct*
 *   - Support: 23
 *   - Endpoint items: 6
 *   - one short bullet per other piece of work
 *
 * "Support" counts tickets worked that day (any action by the person: a reply, a note, a request
 * for information, a resolution), solved or not. The weekly message stacks Monday to Friday under a
 * one-line total.
 */
export interface EodDay {
  day: string;
  support: number;
  endpointItems: number;
  items: string[];
  /** Set when the clinics were closed that day (a holiday). */
  closed: string | null;
}

/** Desk-side event types that count as working a ticket. */
const WORK_EVENTS = new Set(['created', 'responded', 'note', 'waiting', 'resolved', 'reopened']);

/**
 * Ticket ids worked on a day by one person (agent id) or by the whole desk (null). An event counts
 * when that person (or, for the whole desk, any agent) did it on that Eastern calendar day.
 */
export function ticketsWorked(tickets: readonly Ticket[], agent: string | null, day: string): string[] {
  const ids: string[] = [];
  for (const t of tickets) {
    for (const e of t.events) {
      if (!WORK_EVENTS.has(e.type)) continue;
      if (e.by === 'requester' || e.by === 'system') continue;
      if (agent !== null && e.by !== agent) continue;
      if (dayKey(e.at) === day) {
        ids.push(t.id);
        break;
      }
    }
  }
  return ids;
}

/** Index of worked ticket ids by `${agent}:${day}` and `*:${day}`, built once for fast lookups. */
export function workedIndex(tickets: readonly Ticket[]): Map<string, Set<string>> {
  const idx = new Map<string, Set<string>>();
  const add = (k: string, id: string) => {
    let s = idx.get(k);
    if (!s) idx.set(k, (s = new Set()));
    s.add(id);
  };
  for (const t of tickets) {
    for (const e of t.events) {
      if (!WORK_EVENTS.has(e.type) || e.by === 'requester' || e.by === 'system') continue;
      const d = dayKey(e.at);
      add(`${e.by}:${d}`, t.id);
      add(`*:${d}`, t.id);
    }
  }
  return idx;
}

/** Cleans one free-text bullet: single line, no leading bullet marks, collapsed spaces. */
export function cleanItem(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(?:[-*\u2022]\s*)+/, '')
    .trim();
}

export function buildEodDay(
  cal: ClinicCalendar,
  idx: Map<string, Set<string>>,
  logs: readonly WorkLog[],
  agent: string | null,
  day: string,
): EodDay {
  const worked = idx.get(`${agent ?? '*'}:${day}`);
  const mine = logs.filter((l) => l.day === day && (agent === null || l.agent === agent));
  return {
    day,
    support: worked?.size ?? 0,
    endpointItems: mine.reduce((s, l) => s + l.endpointItems, 0),
    items: mine
      .flatMap((l) => l.items)
      .map(cleanItem)
      .filter(Boolean),
    closed: cal.holidays.get(day) ?? null,
  };
}

export function formatEod(d: EodDay): string {
  const lines = [
    `*EOD: ${shortDay(d.day)}*`,
    `- Support: ${d.support}`,
    `- Endpoint items: ${d.endpointItems}`,
  ];
  if (d.closed) lines.push(`- Clinics closed: ${d.closed}`);
  for (const item of d.items) {
    const c = cleanItem(item);
    if (c) lines.push(`- ${c}`);
  }
  return lines.join('\n');
}

/** Monday to Friday of the week containing `day`. */
export function workWeek(day: string): string[] {
  const mon = mondayOf(day);
  return [0, 1, 2, 3, 4].map((i) => addDays(mon, i));
}

export function formatWeek(days: readonly EodDay[]): string {
  const sorted = [...days].sort((a, b) => a.day.localeCompare(b.day));
  if (sorted.length === 0) return '';
  const support = sorted.reduce((s, d) => s + d.support, 0);
  const endpoint = sorted.reduce((s, d) => s + d.endpointItems, 0);
  const head = `*Week of ${shortDay(sorted[0]!.day)}: Support: ${support}, Endpoint items: ${endpoint}*`;
  return [head, ...sorted.map(formatEod)].join('\n\n');
}
