import { cedarlineCalendar } from './calendar';
import { parseLocal } from './time';
import type { EventType, Ticket } from './types';

export const cal = cedarlineCalendar([2025, 2026, 2027, 2028]);

/** Eastern wall-clock time to an instant. Throws on a typo so a broken fixture cannot pass quietly. */
export function at(text: string): number {
  const t = parseLocal(text);
  if (t === null) throw new Error(`bad fixture time ${text}`);
  return t;
}

let n = 0;

export function ticket(
  events: [string, EventType, string?][],
  over: Partial<Omit<Ticket, 'events'>> = {},
): Ticket {
  n++;
  return {
    id: over.id ?? `T-${n}`,
    title: 'Test ticket',
    category: 'print',
    channel: 'chat',
    priority: 'P3',
    requester: 'Test Person',
    department: 'Front Desk',
    location: 'Durham',
    assignee: 'ib',
    contacts: 1,
    escalated: false,
    resolution: events.some((e) => e[1] === 'resolved') ? { code: 'fixed', note: 'Fixed it' } : null,
    workMinutes: 10,
    ...over,
    events: events.map(([t, type, by]) => ({
      at: at(t),
      type,
      by: by ?? (type === 'created' || type === 'resumed' || type === 'reopened' ? 'requester' : 'ib'),
    })),
  };
}
