import { describe, expect, it } from 'vitest';
import { csvCell, parseCsv, ticketsFromCsv, ticketsToCsv, toCsv } from './csv';
import { allFacts } from './metrics';
import { generateSeed, AS_OF } from '../data/seed';
import { cal, ticket } from './fixtures.test-helpers';

describe('CSV writing', () => {
  it('quotes commas, quotes and newlines', () => {
    expect(csvCell('plain')).toBe('plain');
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('two\nlines')).toBe('"two\nlines"');
    expect(csvCell(null)).toBe('');
    expect(csvCell(42)).toBe('42');
  });

  it('defuses spreadsheet formulas in text cells', () => {
    expect(csvCell('=HYPERLINK("http://x")')).toBe('"\'=HYPERLINK(""http://x"")"');
    expect(csvCell('+1')).toBe("'+1");
    expect(csvCell('-cmd')).toBe("'-cmd");
    expect(csvCell('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(csvCell(-5)).toBe('-5');
  });

  it('ends rows with CRLF', () => {
    expect(toCsv(['a', 'b'], [[1, 'x']])).toBe('a,b\r\n1,x\r\n');
  });
});

describe('CSV parsing', () => {
  it('handles quoted fields, doubled quotes, embedded newlines, LF and a BOM', () => {
    expect(parseCsv('\uFEFFa,b\r\n"x, y","say ""hi"""\n"multi\nline",z')).toEqual([
      ['a', 'b'],
      ['x, y', 'say "hi"'],
      ['multi\nline', 'z'],
    ]);
    expect(parseCsv('a,b\n\n1,2\n')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
    expect(parseCsv('a,,c')).toEqual([['a', '', 'c']]);
  });
});

describe('ticket import and export', () => {
  it('round-trips the whole demo year with identical SLA results', () => {
    const { tickets } = generateSeed();
    const csv = ticketsToCsv(tickets);
    const back = ticketsFromCsv(csv);
    expect(back.errors).toEqual([]);
    expect(back.tickets).toHaveLength(tickets.length);
    const a = allFacts(cal, tickets, AS_OF);
    const b = allFacts(cal, back.tickets, AS_OF);
    // The demo data is on whole minutes, the export format's precision, so everything matches exactly.
    const m = (x: number | null) => x;
    for (let i = 0; i < a.length; i++) {
      const x = a[i]!;
      const y = b[i]!;
      expect(y.ticket.id).toBe(x.ticket.id);
      expect(y.resolve.state).toBe(x.resolve.state);
      expect(y.response.state).toBe(x.response.state);
      expect(m(y.resolveBm)).toBe(m(x.resolveBm));
      expect(m(y.lc.resolved)).toBe(m(x.lc.resolved));
      expect(y.fcr).toBe(x.fcr);
      expect(y.reopened).toBe(x.reopened);
    }
  });

  it('reports bad rows with line numbers and imports the good ones', () => {
    const header = 'id,title,category,priority,created,resolved,waiting_periods';
    const csv = [
      header,
      'A-1,Printer jammed,Printer and scanner,P3,2026-10-14 09:00,2026-10-14 10:00,',
      'A-2,Bad category,Fax,P3,2026-10-14 09:00,,',
      'A-3,Bad time,Email,P3,14/10/2026,,',
      'A-1,Duplicate,Email,P3,2026-10-14 09:00,,',
      'A-4,Resolved before created,Email,P2,2026-10-14 09:00,2026-10-13 09:00,',
      'A-5,Bad priority,Email,P9,2026-10-14 09:00,,',
      'A-6,Bad wait,VPN,P3,2026-10-14 09:00,,2026-10-14 10:00/yesterday',
    ].join('\n');
    const r = ticketsFromCsv(csv);
    expect(r.tickets.map((t) => t.id)).toEqual(['A-1']);
    expect(r.errors).toHaveLength(6);
    expect(r.errors[0]).toMatch(/^Line 3: unknown category "Fax"/);
    expect(r.errors[1]).toMatch(/^Line 4: created "14\/10\/2026" is not YYYY-MM-DD HH:MM/);
    expect(r.errors[2]).toMatch(/^Line 5: duplicate id A-1/);
    expect(r.errors[3]).toMatch(/^Line 6: .*out of order|^Line 6: .*before created/);
    expect(r.errors[4]).toMatch(/^Line 7: priority must be P1 to P4/);
    expect(r.errors[5]).toMatch(/^Line 8: waiting period/);
  });

  it('refuses a file without the required columns', () => {
    expect(ticketsFromCsv('id,title\n1,x').errors[0]).toBe('Missing columns: category, priority, created.');
    expect(ticketsFromCsv('').errors[0]).toBe('The file is empty.');
  });

  it('exports a reopened ticket with both resolutions', () => {
    const t = ticket([
      ['2026-10-14 09:00', 'created'],
      ['2026-10-14 09:30', 'resolved'],
      ['2026-10-15 10:00', 'reopened'],
      ['2026-10-15 11:00', 'resolved'],
    ]);
    const [, row] = parseCsv(ticketsToCsv([t]));
    expect(row).toContain('2026-10-14 09:30');
    expect(row).toContain('2026-10-15 10:00');
    expect(row).toContain('2026-10-15 11:00');
  });
});
