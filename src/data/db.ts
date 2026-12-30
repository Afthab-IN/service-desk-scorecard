import Dexie, { type EntityTable } from 'dexie';
import type { Annotation, Ticket, WorkLog } from '../domain/types';

export interface MetaRow {
  key: string;
  value: unknown;
}

export class ScorecardDb extends Dexie {
  tickets!: EntityTable<Ticket, 'id'>;
  workLogs!: EntityTable<WorkLog, 'key'>;
  annotations!: EntityTable<Annotation, 'id'>;
  meta!: EntityTable<MetaRow, 'key'>;

  constructor(name = 'service-desk-scorecard') {
    super(name);
    this.version(1).stores({
      tickets: 'id',
      workLogs: 'key, day, agent',
      annotations: 'id, day',
      meta: 'key',
    });
  }
}

let shared: ScorecardDb | null = null;

export function getDb(): ScorecardDb {
  if (!shared) shared = new ScorecardDb();
  return shared;
}
