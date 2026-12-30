import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { ScorecardDb } from './db';
import {
  addAnnotation,
  deleteAnnotation,
  ensureSeeded,
  importTickets,
  resetDemo,
  saveWorkLog,
  setIntroHidden,
  setPlan,
} from './repo';
import { ticketsFromCsv } from '../domain/csv';

let n = 0;
const dbs: ScorecardDb[] = [];
function fresh(name = `test-${++n}`) {
  const db = new ScorecardDb(name);
  dbs.push(db);
  return db;
}
afterEach(async () => {
  for (const db of dbs.splice(0)) {
    db.close();
    await db.delete();
  }
});

describe('repository', () => {
  it('seeds once even when two tabs race', async () => {
    const a = fresh('race');
    const b = new ScorecardDb('race');
    dbs.push(b);
    await Promise.all([ensureSeeded(a), ensureSeeded(b)]);
    const count = await a.tickets.count();
    expect(count).toBeGreaterThan(3600);
    expect(await b.tickets.count()).toBe(count);
    expect(await a.annotations.count()).toBe(10);
  });

  it('keeps edits across a fresh connection and does not reseed', async () => {
    const db = fresh('persist');
    await ensureSeeded(db);
    await saveWorkLog(db, 'ib', '2026-10-14', 4, ['  - Vendor call  ', '', 'Swapped a dock']);
    db.close();
    const again = new ScorecardDb('persist');
    dbs.push(again);
    await ensureSeeded(again);
    expect(await again.workLogs.get('ib:2026-10-14')).toMatchObject({
      endpointItems: 4,
      items: ['Vendor call', 'Swapped a dock'],
    });
  });

  it('validates work logs and annotations', async () => {
    const db = fresh();
    await expect(saveWorkLog(db, 'ib', '2026-02-30', 1, [])).rejects.toThrow('Not a date');
    await expect(saveWorkLog(db, 'ib', '2026-10-14', -1, [])).rejects.toThrow('whole number');
    await expect(addAnnotation(db, '2026-10-14', '   ', 'change')).rejects.toThrow('label');
    await expect(addAnnotation(db, '2026-10-14', 'x'.repeat(61), 'change')).rejects.toThrow('60');
  });

  it('numbers new annotations after the highest id and deletes them', async () => {
    const db = fresh();
    await ensureSeeded(db);
    const a = await addAnnotation(db, '2026-12-01', 'Printer fleet audit', 'change');
    expect(a.id).toBe('AN-11');
    await deleteAnnotation(db, a.id);
    expect(await db.annotations.count()).toBe(10);
  });

  it('records automation plans and clears them', async () => {
    const db = fresh();
    await ensureSeeded(db);
    await setPlan(db, 'print:jobs+print+queue+stuck', 'planned');
    await setPlan(db, 'mfa:mfa+phone', 'dismissed');
    await setPlan(db, 'mfa:mfa+phone', null);
    expect((await db.meta.get('plans'))?.value).toEqual({ 'print:jobs+print+queue+stuck': 'planned' });
  });

  it('imports tickets, moves the snapshot, and reset brings the demo back but keeps the intro choice', async () => {
    const db = fresh();
    await ensureSeeded(db);
    await setIntroHidden(db, true);
    const { tickets } = ticketsFromCsv(
      'id,title,category,priority,created,resolved\nX-1,Printer jammed,Printer and scanner,P3,2027-02-01 09:00,2027-02-01 10:00\n',
    );
    const ds = await importTickets(db, tickets, 'export.csv');
    expect(ds).toMatchObject({ source: 'import', firstDay: '2027-02-01', lastDay: '2027-02-01' });
    expect(await db.tickets.count()).toBe(1);
    await expect(importTickets(db, [], 'empty.csv')).rejects.toThrow('Nothing to import');
    await resetDemo(db);
    expect(await db.tickets.count()).toBeGreaterThan(3600);
    expect((await db.meta.get('dataset'))?.value).toMatchObject({ source: 'demo' });
    expect((await db.meta.get('introHidden'))?.value).toBe(true);
  });
});
