import { describe, expect, it } from 'vitest';
import {
  AUTOMATION,
  clusterTickets,
  overlapCoefficient,
  recurringIssues,
  stripLocation,
  suggest,
  tokenize,
} from './clusters';
import { ticket } from './fixtures.test-helpers';
import type { CategoryId, ResolutionCode, Ticket } from './types';

function t(
  title: string,
  category: CategoryId = 'print',
  res: [ResolutionCode, string] = ['fixed', 'Restarted the print spooler'],
  work = 10,
): Ticket {
  return ticket(
    [
      ['2026-10-14 09:00', 'created'],
      ['2026-10-14 09:10', 'resolved'],
    ],
    { title, category, resolution: { code: res[0], note: res[1] }, workMinutes: work },
  );
}

describe('tokenize', () => {
  it('folds synonyms, stems and contractions', () => {
    expect(tokenize("Scanner won't send scans to ChartWell")).toEqual([
      'scan',
      'cannot',
      'send',
      'chartwell',
    ]);
    expect(tokenize('Cannot log in to Wi-Fi')).toEqual(['cannot', 'login', 'wifi']);
    expect(tokenize('Locked out of ChartWell')).toEqual(['lock', 'chartwell']);
  });

  it('drops locations, numbers, months and stop words', () => {
    expect(tokenize('Printer 3 at Durham jammed on 14 Oct')).toEqual(['print', 'jam']);
    expect(tokenize('The printer at Boone is not working')).toEqual(['print', 'fail']);
  });
});

describe('overlap coefficient', () => {
  it('scores a subset as a full match and counts shared tokens', () => {
    expect(overlapCoefficient(['a', 'b'], ['a', 'b', 'c'])).toEqual({ score: 1, shared: 2 });
    expect(overlapCoefficient(['a', 'x'], ['a', 'b', 'c'])).toEqual({ score: 0.5, shared: 1 });
    expect(overlapCoefficient([], ['a']).score).toBe(0);
  });
});

describe('clustering', () => {
  const scan = [
    'Scan to ChartWell failing',
    'Scans not reaching ChartWell',
    'Scan to ChartWell failing at Boone',
    "Front desk scanner can't send to ChartWell",
  ];
  const spool = [
    'Print jobs stuck in queue',
    'Printer queue stuck at Knoxville',
    "Can't print, jobs stuck in queue",
  ];

  it('groups paraphrases and keeps different problems apart', () => {
    const tickets = [...scan, ...spool, ...scan, ...spool, ...scan, ...spool].map((x) => t(x));
    const clusters = clusterTickets(tickets, { minDocFreq: 1 }).sort(
      (a, b) => b.members.length - a.members.length,
    );
    expect(clusters).toHaveLength(2);
    expect(clusters[0]!.members).toHaveLength(12);
    expect(clusters[0]!.signature).toEqual(['chartwell', 'fail', 'scan']);
    expect(clusters[1]!.signature).toEqual(['jobs', 'print', 'queue', 'stuck']);
  });

  it('never merges across categories', () => {
    const a = Array.from({ length: 5 }, () => t('Wristband printer offline', 'print'));
    const b = Array.from({ length: 5 }, () => t('Wristband printer offline', 'hardware'));
    expect(clusterTickets([...a, ...b], { minDocFreq: 1 })).toHaveLength(2);
  });

  it('needs two shared tokens, so one common word is not enough', () => {
    const tickets = [...Array(4).fill('ChartWell slow'), ...Array(4).fill('ChartWell token error')].map((x) =>
      t(x as string, 'ehr'),
    );
    expect(clusterTickets(tickets, { minDocFreq: 1 })).toHaveLength(2);
  });

  it('ignores rare tokens such as names and asset tags', () => {
    const tickets = ['Laptop slow for Maya', 'Laptop slow for Omar', 'Laptop slow for Ruth'].map((x) =>
      t(x, 'hardware'),
    );
    const [c] = clusterTickets(tickets, { minDocFreq: 2 });
    expect(c!.members).toHaveLength(3);
    expect(c!.signature).toEqual(['laptop', 'slow']);
  });

  it('groups each request category as one workflow', () => {
    const tickets = [
      'New starter setup: Physician',
      'New starter setup: Registered Nurse',
      'New starter setup: Billing Specialist',
    ].map((x) => t(x, 'starter', ['fulfilled', 'Ready']));
    expect(clusterTickets(tickets, { minDocFreq: 1 })).toHaveLength(1);
  });
});

describe('knowledge article candidates', () => {
  it('flags a short standard fix or a how-to, but not a long fix or a workflow', () => {
    const run = (work: number, res: [ResolutionCode, string]) =>
      recurringIssues(
        Array.from({ length: 10 }, () => t('Printer queue stuck', 'print', res, work)),
        365,
        { minDocFreq: 1 },
      )[0]!;
    expect(run(15, ['fixed', 'Cleared the queue']).kbCandidate).toBe(true);
    expect(run(45, ['fixed', 'Rebuilt the print server']).kbCandidate).toBe(false);
    expect(run(45, ['how-to', 'Showed how to pick the tray']).kbCandidate).toBe(true);
    const starters = recurringIssues(
      Array.from({ length: 10 }, () => t('New starter setup', 'starter', ['fulfilled', 'Ready'], 5)),
      365,
      { minDocFreq: 1 },
    )[0]!;
    expect(starters.kbCandidate).toBe(false);
  });
});

describe('automation suggestions', () => {
  const none = { note: '', share: 0 };
  const fixed = { code: 'fixed' as const, share: 0.9 };
  it('applies the rules in order', () => {
    expect(suggest('starter', [], none, { code: 'fulfilled', share: 1 }, 0).kind).toBe('request-workflow');
    expect(suggest('mfa', ['mfa', 'phone'], { note: 'Re-registered', share: 1 }, fixed, 0).kind).toBe(
      'self-service',
    );
    expect(suggest('ehr', ['chartwell', 'lock'], { note: 'Unlocked', share: 1 }, fixed, 0).kind).toBe(
      'self-service',
    );
    expect(suggest('email', ['mailbox'], none, { code: 'access-granted', share: 0.9 }, 0).kind).toBe(
      'request-workflow',
    );
    expect(
      suggest('print', ['print', 'queue'], { note: 'Restarted the print spooler', share: 0.8 }, fixed, 0)
        .kind,
    ).toBe('script');
    expect(
      suggest('print', ['print', 'queue'], { note: 'Restarted the print spooler', share: 0.5 }, fixed, 0.6)
        .kind,
    ).toBe('knowledge-article');
    expect(suggest('wifi', ['wifi', 'drop'], { note: 'Moved channel', share: 0.4 }, fixed, 0.1).kind).toBe(
      'problem-record',
    );
  });

  it('estimates hours saved from volume, handle time and deflection', () => {
    const tickets = Array.from({ length: 20 }, () =>
      t('Print jobs stuck in queue', 'print', ['fixed', 'Restarted the print spooler'], 12),
    );
    const [issue] = recurringIssues(tickets, 182.5, { minDocFreq: 1 });
    expect(issue!.kind).toBe('script');
    expect(issue!.perYear).toBeCloseTo(40);
    expect(issue!.hoursSavedPerYear).toBeCloseTo((40 * 12 * AUTOMATION.script.deflection) / 60);
    expect(issue!.kbCandidate).toBe(true);
    expect(issue!.label).toBe('Print jobs stuck in queue');
  });

  it('leaves out clusters below the minimum count and ranks by hours saved', () => {
    const small = Array.from({ length: 3 }, () => t('Fax line dead', 'phone'));
    const cheap = Array.from({ length: 10 }, () =>
      t('Guest Wi-Fi password', 'wifi', ['how-to', 'Pointed to the card'], 3),
    );
    const dear = Array.from({ length: 10 }, () =>
      t('Laptop very slow', 'hardware', ['replaced', 'Replaced the SSD'], 60),
    );
    const out = recurringIssues([...small, ...cheap, ...dear], 365, { minDocFreq: 1, minCount: 8 });
    expect(out.map((o) => o.category)).toEqual(['hardware', 'wifi']);
  });

  it('removes location names from labels', () => {
    expect(stripLocation('Printer queue stuck at Knoxville')).toBe('Printer queue stuck');
    expect(stripLocation('Schedule not showing in ChartWell for Boone')).toBe(
      'Schedule not showing in ChartWell',
    );
    expect(stripLocation('Wi-Fi slow, Durham')).toBe('Wi-Fi slow');
  });
});
