import { cleanItem } from '../domain/eod';
import { isDayKey } from '../domain/periods';
import { dayKey } from '../domain/time';
import type { Annotation, AnnotationKind, Ticket, WorkLog } from '../domain/types';
import type { ScorecardDb } from './db';
import { AS_OF, DATA_FIRST_DAY, DATA_LAST_DAY } from './window';

export const SEED_VERSION = 1;

export type PlanStatus = 'planned' | 'done' | 'dismissed';

export interface Dataset {
  source: 'demo' | 'import';
  name: string;
  /** Snapshot instant: metrics treat this as "now". */
  asOf: number;
  firstDay: string;
  lastDay: string;
}

export const DEMO_DATASET: Dataset = {
  source: 'demo',
  name: 'Cedarline Health demo year',
  asOf: AS_OF,
  firstDay: DATA_FIRST_DAY,
  lastDay: DATA_LAST_DAY,
};

type Seed = ReturnType<typeof import('./seed').generateSeed>;

/** The generator is only needed on first visit or reset, so it loads on demand, outside any transaction. */
async function buildSeed(): Promise<Seed> {
  const { generateSeed } = await import('./seed');
  return generateSeed();
}

/** Writes the demo year. Must run inside a transaction and must not await anything but Dexie calls. */
async function writeDemo(db: ScorecardDb, seed: Seed): Promise<void> {
  await Promise.all([db.tickets.clear(), db.workLogs.clear(), db.annotations.clear(), db.meta.clear()]);
  await db.tickets.bulkPut(seed.tickets);
  await db.workLogs.bulkPut(seed.workLogs);
  await db.annotations.bulkPut(seed.annotations);
  await db.meta.bulkPut([
    { key: 'seedVersion', value: SEED_VERSION },
    { key: 'dataset', value: DEMO_DATASET },
    { key: 'plans', value: {} },
  ]);
}

/**
 * Seeds the demo data once. Safe when two tabs open at the same moment: the version check is repeated
 * inside the write transaction, so the second tab finds the data already there and writes nothing.
 */
export async function ensureSeeded(db: ScorecardDb): Promise<void> {
  const v = await db.meta.get('seedVersion');
  if (v?.value === SEED_VERSION) return;
  const seed = await buildSeed();
  await db.transaction('rw', [db.tickets, db.workLogs, db.annotations, db.meta], async () => {
    const again = await db.meta.get('seedVersion');
    if (again?.value === SEED_VERSION) return;
    await writeDemo(db, seed);
  });
}

export async function resetDemo(db: ScorecardDb): Promise<void> {
  const seed = await buildSeed();
  await db.transaction('rw', [db.tickets, db.workLogs, db.annotations, db.meta], async () => {
    const intro = await db.meta.get('introHidden');
    await writeDemo(db, seed);
    if (intro) await db.meta.put(intro);
  });
}

/** Replaces the tickets with an import. Work logs and annotations stay; the snapshot moves to the latest event. */
export async function importTickets(db: ScorecardDb, tickets: Ticket[], name: string): Promise<Dataset> {
  if (tickets.length === 0) throw new Error('Nothing to import.');
  let first = Number.POSITIVE_INFINITY;
  let last = 0;
  for (const t of tickets)
    for (const e of t.events) {
      if (e.at < first) first = e.at;
      if (e.at > last) last = e.at;
    }
  const dataset: Dataset = {
    source: 'import',
    name,
    asOf: last,
    firstDay: dayKey(first),
    lastDay: dayKey(last),
  };
  await db.transaction('rw', [db.tickets, db.meta], async () => {
    await db.tickets.clear();
    await db.tickets.bulkPut(tickets);
    await db.meta.put({ key: 'dataset', value: dataset });
    await db.meta.put({ key: 'plans', value: {} });
  });
  return dataset;
}

export async function saveWorkLog(
  db: ScorecardDb,
  agent: string,
  day: string,
  endpointItems: number,
  items: string[],
): Promise<WorkLog> {
  if (!isDayKey(day)) throw new Error(`Not a date: ${day}`);
  if (!Number.isInteger(endpointItems) || endpointItems < 0 || endpointItems > 999)
    throw new Error('Endpoint items must be a whole number from 0 to 999.');
  const log: WorkLog = {
    key: `${agent}:${day}`,
    agent,
    day,
    endpointItems,
    items: items.map(cleanItem).filter(Boolean).slice(0, 12),
  };
  await db.workLogs.put(log);
  return log;
}

export async function addAnnotation(
  db: ScorecardDb,
  day: string,
  label: string,
  kind: AnnotationKind,
): Promise<Annotation> {
  const text = label.replace(/\s+/g, ' ').trim();
  if (!isDayKey(day)) throw new Error('Pick a date.');
  if (!text) throw new Error('Write a short label.');
  if (text.length > 60) throw new Error('Keep the label to 60 characters.');
  return db.transaction('rw', db.annotations, async () => {
    const all = await db.annotations.toArray();
    const next = all.reduce((m, a) => Math.max(m, Number(a.id.replace(/\D/g, '')) || 0), 0) + 1;
    const a: Annotation = { id: `AN-${String(next).padStart(2, '0')}`, day, label: text, kind };
    await db.annotations.put(a);
    return a;
  });
}

export async function deleteAnnotation(db: ScorecardDb, id: string): Promise<void> {
  await db.annotations.delete(id);
}

export async function setPlan(db: ScorecardDb, key: string, status: PlanStatus | null): Promise<void> {
  await db.transaction('rw', db.meta, async () => {
    const row = await db.meta.get('plans');
    const plans = { ...((row?.value as Record<string, PlanStatus> | undefined) ?? {}) };
    if (status === null) delete plans[key];
    else plans[key] = status;
    await db.meta.put({ key: 'plans', value: plans });
  });
}

export async function setIntroHidden(db: ScorecardDb, hidden: boolean): Promise<void> {
  await db.meta.put({ key: 'introHidden', value: hidden });
}
