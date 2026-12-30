import { describe, expect, it } from 'vitest';
import { buildEodDay, cleanItem, formatEod, formatWeek, ticketsWorked, workWeek, workedIndex } from './eod';
import { cal, ticket } from './fixtures.test-helpers';
import type { WorkLog } from './types';

const tickets = [
  // Imani resolves it the same day.
  ticket([
    ['2026-10-14 09:00', 'created'],
    ['2026-10-14 09:05', 'responded', 'ib'],
    ['2026-10-14 09:30', 'resolved', 'ib'],
  ]),
  // Imani works it Wednesday, it is still open: counts, solved or not.
  ticket([
    ['2026-10-13 16:00', 'created'],
    ['2026-10-14 10:00', 'note', 'ib'],
  ]),
  // Only the requester touched it on Wednesday: does not count.
  ticket([
    ['2026-10-13 09:00', 'created'],
    ['2026-10-13 09:20', 'waiting', 'ib'],
    ['2026-10-14 11:00', 'resumed', 'requester'],
    ['2026-10-15 09:00', 'resolved', 'ib'],
  ]),
  // Marcus's ticket.
  ticket([
    ['2026-10-14 13:00', 'created'],
    ['2026-10-14 13:10', 'responded', 'mb'],
  ]),
  // Worked at 23:30 Eastern on Wednesday, which is Thursday in UTC.
  ticket([
    ['2026-10-14 23:00', 'created'],
    ['2026-10-14 23:30', 'responded', 'ib'],
  ]),
];

const logs: WorkLog[] = [
  {
    key: 'ib:2026-10-14',
    agent: 'ib',
    day: '2026-10-14',
    endpointItems: 2,
    items: ['Restocked the loaner shelf', '  - Updated the scan article  '],
  },
  {
    key: 'mb:2026-10-14',
    agent: 'mb',
    day: '2026-10-14',
    endpointItems: 6,
    items: ['Patched front desk PCs at Durham'],
  },
];

describe('tickets worked', () => {
  it('counts any desk action by the person that Eastern day, solved or not', () => {
    expect(ticketsWorked(tickets, 'ib', '2026-10-14')).toEqual([
      tickets[0]!.id,
      tickets[1]!.id,
      tickets[4]!.id,
    ]);
    expect(ticketsWorked(tickets, 'mb', '2026-10-14')).toEqual([tickets[3]!.id]);
    expect(ticketsWorked(tickets, null, '2026-10-14')).toHaveLength(4);
    expect(ticketsWorked(tickets, 'ib', '2026-10-15')).toEqual([tickets[2]!.id]);
  });

  it('builds the same counts from the index', () => {
    const idx = workedIndex(tickets);
    expect(idx.get('ib:2026-10-14')?.size).toBe(3);
    expect(idx.get('*:2026-10-14')?.size).toBe(4);
  });
});

describe('EOD message', () => {
  it('has the exact team format', () => {
    const day = buildEodDay(cal, workedIndex(tickets), logs, 'ib', '2026-10-14');
    expect(formatEod(day)).toBe(
      [
        '*EOD: Wed 14 Oct*',
        '- Support: 3',
        '- Endpoint items: 2',
        '- Restocked the loaner shelf',
        '- Updated the scan article',
      ].join('\n'),
    );
  });

  it('adds up the whole desk', () => {
    const day = buildEodDay(cal, workedIndex(tickets), logs, null, '2026-10-14');
    expect(day.support).toBe(4);
    expect(day.endpointItems).toBe(8);
    expect(day.items).toHaveLength(3);
  });

  it('keeps the Support and Endpoint lines on a quiet day and notes a closure', () => {
    const day = buildEodDay(cal, new Map(), [], 'ib', '2026-11-26');
    expect(formatEod(day)).toBe(
      '*EOD: Thu 26 Nov*\n- Support: 0\n- Endpoint items: 0\n- Clinics closed: Thanksgiving',
    );
  });

  it('cleans free text into one short bullet', () => {
    expect(cleanItem('  - * Vendor call\nwith ChartWell  ')).toBe('Vendor call with ChartWell');
    expect(cleanItem('\u2022 Swapped AP')).toBe('Swapped AP');
    expect(cleanItem('   ')).toBe('');
    expect(
      formatEod({ day: '2026-10-14', support: 1, endpointItems: 0, items: ['', '  '], closed: null }),
    ).toBe('*EOD: Wed 14 Oct*\n- Support: 1\n- Endpoint items: 0');
  });
});

describe('weekly message', () => {
  it('stacks Monday to Friday under a one-line total', () => {
    const days = workWeek('2026-10-14').map((d, i) => ({
      day: d,
      support: 10 + i,
      endpointItems: i,
      items: i === 2 ? ['Vendor call'] : [],
      closed: null,
    }));
    expect(workWeek('2026-10-14')).toEqual([
      '2026-10-12',
      '2026-10-13',
      '2026-10-14',
      '2026-10-15',
      '2026-10-16',
    ]);
    const text = formatWeek([...days].reverse());
    const blocks = text.split('\n\n');
    expect(blocks).toHaveLength(6);
    expect(blocks[0]).toBe('*Week of Mon 12 Oct: Support: 60, Endpoint items: 10*');
    expect(blocks[1]).toBe('*EOD: Mon 12 Oct*\n- Support: 10\n- Endpoint items: 0');
    expect(blocks[3]).toBe('*EOD: Wed 14 Oct*\n- Support: 12\n- Endpoint items: 2\n- Vendor call');
    expect(blocks[5]!.startsWith('*EOD: Fri 16 Oct*')).toBe(true);
    expect(formatWeek([])).toBe('');
  });
});
