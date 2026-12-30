import { liveQuery } from 'dexie';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { cedarlineCalendar, type ClinicCalendar } from '../domain/calendar';
import { workedIndex } from '../domain/eod';
import { allFacts, type TicketFacts } from '../domain/metrics';
import { AGENTS, type Agent, type Annotation, type Ticket, type WorkLog } from '../domain/types';
import { getDb, type ScorecardDb } from '../data/db';
import { DEMO_DATASET, ensureSeeded, type Dataset, type PlanStatus } from '../data/repo';

export interface Notice {
  id: number;
  text: string;
  tone: 'ok' | 'error';
}

interface Raw {
  tickets: Ticket[] | null;
  workLogs: WorkLog[] | null;
  annotations: Annotation[] | null;
  meta: Map<string, unknown> | null;
}

export interface Store {
  status: 'loading' | 'ready' | 'error';
  error: string | null;
  db: ScorecardDb;
  tickets: Ticket[];
  facts: TicketFacts[];
  factsById: Map<string, TicketFacts>;
  workLogs: WorkLog[];
  annotations: Annotation[];
  dataset: Dataset;
  plans: Record<string, PlanStatus>;
  introHidden: boolean;
  cal: ClinicCalendar;
  worked: Map<string, Set<string>>;
  agents: Agent[];
  notices: Notice[];
  notify: (text: string, tone?: Notice['tone']) => void;
  dismiss: (id: number) => void;
  /** Runs a repository call and reports failure as a notice instead of throwing. */
  run: <T>(fn: (db: ScorecardDb) => Promise<T>, ok?: string) => Promise<T | undefined>;
}

const Ctx = createContext<Store | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const db = useMemo(() => getDb(), []);
  const [raw, setRaw] = useState<Raw>({ tickets: null, workLogs: null, annotations: null, meta: null });
  const [error, setError] = useState<string | null>(null);
  const [notices, setNotices] = useState<Notice[]>([]);
  const nextId = useRef(1);

  useEffect(() => {
    let cancelled = false;
    const subs: { unsubscribe(): void }[] = [];
    ensureSeeded(db)
      .then(() => {
        if (cancelled) return;
        const watch = <K extends keyof Raw>(key: K, q: () => Promise<Raw[K]>) =>
          subs.push(
            liveQuery(q).subscribe({
              next: (v) => setRaw((r) => ({ ...r, [key]: v })),
              error: (e: unknown) => setError(e instanceof Error ? e.message : String(e)),
            }),
          );
        watch('tickets', () => db.tickets.toArray());
        watch('workLogs', () => db.workLogs.toArray());
        watch('annotations', () => db.annotations.orderBy('day').toArray());
        watch('meta', async () => new Map((await db.meta.toArray()).map((m) => [m.key, m.value])));
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
    return () => {
      cancelled = true;
      subs.forEach((s) => s.unsubscribe());
    };
  }, [db]);

  const dataset = (raw.meta?.get('dataset') as Dataset | undefined) ?? DEMO_DATASET;
  const cal = useMemo(() => {
    const a = Number(dataset.firstDay.slice(0, 4));
    const b = Number(dataset.lastDay.slice(0, 4));
    const years: number[] = [];
    for (let y = a - 1; y <= b + 1; y++) years.push(y);
    return cedarlineCalendar(years);
  }, [dataset.firstDay, dataset.lastDay]);

  const tickets = raw.tickets;
  const facts = useMemo(
    () => (tickets ? allFacts(cal, tickets, dataset.asOf) : []),
    [cal, tickets, dataset.asOf],
  );
  const factsById = useMemo(() => new Map(facts.map((f) => [f.ticket.id, f])), [facts]);
  const worked = useMemo(() => (tickets ? workedIndex(tickets) : new Map<string, Set<string>>()), [tickets]);
  const agents = useMemo(() => {
    const extra = new Set<string>();
    for (const t of tickets ?? []) if (!AGENTS.some((a) => a.id === t.assignee)) extra.add(t.assignee);
    return [...AGENTS, ...[...extra].sort().map((id) => ({ id, name: id, role: 'Imported assignee' }))];
  }, [tickets]);

  const dismiss = useCallback((id: number) => setNotices((n) => n.filter((x) => x.id !== id)), []);
  const notify = useCallback(
    (text: string, tone: Notice['tone'] = 'ok') => {
      const id = nextId.current++;
      setNotices((n) => [...n.slice(-2), { id, text, tone }]);
      window.setTimeout(() => dismiss(id), 5000);
    },
    [dismiss],
  );
  const run = useCallback(
    async <T,>(fn: (d: ScorecardDb) => Promise<T>, ok?: string) => {
      try {
        const v = await fn(db);
        if (ok) notify(ok);
        return v;
      } catch (e) {
        notify(e instanceof Error ? e.message : String(e), 'error');
        return undefined;
      }
    },
    [db, notify],
  );

  const ready =
    raw.tickets !== null && raw.workLogs !== null && raw.annotations !== null && raw.meta !== null;
  const value: Store = {
    status: error ? 'error' : ready ? 'ready' : 'loading',
    error,
    db,
    tickets: raw.tickets ?? [],
    facts,
    factsById,
    workLogs: raw.workLogs ?? [],
    annotations: raw.annotations ?? [],
    dataset,
    plans: (raw.meta?.get('plans') as Record<string, PlanStatus> | undefined) ?? {},
    introHidden: raw.meta?.get('introHidden') === true,
    cal,
    worked,
    agents,
    notices,
    notify,
    dismiss,
    run,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore(): Store {
  const s = useContext(Ctx);
  if (!s) throw new Error('useStore outside StoreProvider');
  return s;
}
