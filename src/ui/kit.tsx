import {
  ArrowDownIcon,
  ArrowUpIcon,
  CaretLeftIcon,
  CaretRightIcon,
  CheckIcon,
  CopyIcon,
  MinusIcon,
} from '@phosphor-icons/react';
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useStore } from '../app/store';
import {
  monthPeriod,
  nextPeriod,
  parsePeriod,
  previousPeriod,
  quarterPeriod,
  yearPeriod,
  type Period,
  type PeriodKind,
} from '../domain/periods';
import { deltaText, verdict, type Kpi } from '../domain/report';
import { Led } from './Led';

export function PageHead({
  title,
  lede,
  children,
}: {
  title: string;
  lede?: ReactNode;
  children?: ReactNode;
}) {
  useEffect(() => {
    document.title = `${title} | Service Desk Scorecard`;
  }, [title]);
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {lede && <p className="lede">{lede}</p>}
      </div>
      {children && <div className="page-tools">{children}</div>}
    </div>
  );
}

export function Panel({
  title,
  sub,
  action,
  children,
  className = '',
  testId,
  headingLevel = 2,
}: {
  title: string;
  sub?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  testId?: string;
  headingLevel?: 2 | 3;
}) {
  const id = useId();
  const H = headingLevel === 2 ? 'h2' : 'h3';
  return (
    <section className={`panel ${className}`} aria-labelledby={id} data-testid={testId}>
      <div className="panel-head">
        <H id={id}>{title}</H>
        {action}
        {sub && <p className="panel-sub">{sub}</p>}
      </div>
      {children}
    </section>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty" role="status">
      <strong>{title}</strong>
      {children}
    </div>
  );
}

export function Delta({ kpi, prevLabel }: { kpi: Kpi; prevLabel?: string }) {
  const v = verdict(kpi);
  const text = deltaText(kpi);
  if (v === null || text === null)
    return <span className="delta">{prevLabel ? `No ${prevLabel} data` : 'No comparison'}</span>;
  const up = kpi.value! > kpi.previous!;
  const Icon = v === 'flat' ? MinusIcon : up ? ArrowUpIcon : ArrowDownIcon;
  const word = v === 'flat' ? 'about level' : v;
  return (
    <span className={`delta ${v}`}>
      <Icon weight="bold" aria-hidden="true" />
      {text}
      <span className="sr-only">, {word}</span>
    </span>
  );
}

/** Data window helpers: periods are offered only where there is data. */
export function useDataWindow() {
  const { dataset } = useStore();
  return { first: dataset.firstDay, last: dataset.lastDay };
}

function containing(kind: PeriodKind, day: string): Period {
  const y = Number(day.slice(0, 4));
  const m = Number(day.slice(5, 7));
  if (kind === 'year') return yearPeriod(y);
  if (kind === 'quarter') return quarterPeriod(y, Math.floor((m - 1) / 3) + 1);
  return monthPeriod(y, m);
}

/**
 * The period in the URL (?p=2026-Q4), limited to month, quarter or year and to the data window.
 * Defaults to the latest quarter.
 */
export function usePeriod(defaultKind: 'month' | 'quarter' | 'year' = 'quarter') {
  const [params, setParams] = useSearchParams();
  const { first, last } = useDataWindow();
  const fallback = containing(defaultKind, last);
  const parsed = parsePeriod(params.get('p') ?? '');
  const period =
    parsed &&
    parsed.kind !== 'week' &&
    parsed.kind !== 'day' &&
    parsed.lastDay >= first &&
    parsed.firstDay <= last
      ? parsed
      : fallback;
  const set = (p: Period) => {
    const next = new URLSearchParams(params);
    next.set('p', p.id);
    setParams(next, { replace: true });
  };
  return { period, set, first, last };
}

export function PeriodPicker({ period, set, first, last }: ReturnType<typeof usePeriod>) {
  const prev = previousPeriod(period);
  const next = nextPeriod(period);
  const kinds: ['month' | 'quarter' | 'year', string][] = [
    ['month', 'Month'],
    ['quarter', 'Quarter'],
    ['year', 'Year'],
  ];
  // A scoreboard shows the period as a number: the quarter, the month, or the year.
  const ledValue =
    period.kind === 'quarter'
      ? period.id.slice(-1)
      : period.kind === 'month'
        ? period.id.slice(5, 7)
        : period.id;
  return (
    <div className="period" role="group" aria-label="Period">
      <div className="seg">
        {kinds.map(([k, label]) => (
          <button
            key={k}
            type="button"
            aria-pressed={period.kind === k}
            onClick={() => set(containing(k, period.lastDay < last ? period.lastDay : last))}
          >
            {label}
          </button>
        ))}
      </div>
      <button
        type="button"
        className="btn btn-icon"
        onClick={() => set(prev)}
        disabled={prev.lastDay < first}
        aria-label={`Previous: ${prev.label}`}
      >
        <CaretLeftIcon weight="bold" aria-hidden="true" />
      </button>
      <div className="period-now">
        <Led value={ledValue} label={period.label} tone="ink" />
        <small aria-hidden="true">{period.label}</small>
      </div>
      <button
        type="button"
        className="btn btn-icon"
        onClick={() => set(next)}
        disabled={next.firstDay > last}
        aria-label={`Next: ${next.label}`}
      >
        <CaretRightIcon weight="bold" aria-hidden="true" />
      </button>
    </div>
  );
}

/** Copies text, with a fallback for browsers without the async clipboard. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.className = 'sr-only';
    document.body.appendChild(ta);
    ta.select();
    let ok: boolean;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    ta.remove();
    return ok;
  }
}

export function CopyButton({
  text,
  label = 'Copy',
  className = 'btn btn-primary',
}: {
  text: string;
  label?: string;
  className?: string;
}) {
  const [state, setState] = useState<'idle' | 'done' | 'fail'>('idle');
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return (
    <>
      <button
        type="button"
        className={className}
        onClick={async () => {
          const ok = await copyText(text);
          setState(ok ? 'done' : 'fail');
          window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => setState('idle'), 2200);
        }}
      >
        {state === 'done' ? (
          <CheckIcon weight="bold" aria-hidden="true" />
        ) : (
          <CopyIcon weight="bold" aria-hidden="true" />
        )}
        {state === 'done' ? 'Copied' : label}
      </button>
      <span className="sr-only" role="status">
        {state === 'done'
          ? 'Copied to the clipboard'
          : state === 'fail'
            ? 'Copy failed: select the text and copy it by hand'
            : ''}
      </span>
    </>
  );
}

export function download(filename: string, content: string, type = 'text/csv;charset=utf-8') {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** A confirm dialog built on the native <dialog> element (focus trap and Escape come free). */
export function Confirm({
  open,
  title,
  body,
  confirmLabel,
  danger = false,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  body: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} aria-labelledby={titleId} onClose={onClose}>
      <h2 id={titleId}>{title}</h2>
      <div>{body}</div>
      <div className="dialog-actions">
        <button type="button" className="btn" onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className={danger ? 'btn btn-danger' : 'btn btn-primary'}
          onClick={() => {
            onConfirm();
            onClose();
          }}
        >
          {confirmLabel}
        </button>
      </div>
    </dialog>
  );
}

export function Skeleton() {
  const blocks = useMemo(() => [72, 190, 300, 260], []);
  return (
    <div className="skeleton" aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading the scorecard</span>
      {blocks.map((h, i) => (
        <div key={i} className="sk" style={{ height: h }} />
      ))}
    </div>
  );
}

export function PriorityPill({ p }: { p: string }) {
  return <span className={`pill ${p.toLowerCase()}`}>{p}</span>;
}
