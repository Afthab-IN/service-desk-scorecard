import { ArrowCounterClockwiseIcon, ListIcon, XIcon } from '@phosphor-icons/react';
import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useStore } from '../app/store';
import { resetDemo } from '../data/repo';
import { shortDay, stamp } from '../domain/time';
import { dayKey } from '../domain/time';
import { Confirm } from './kit';

const NAV: [string, string][] = [
  ['/', 'Scoreboard'],
  ['/trends', 'Trends'],
  ['/recurring', 'Recurring issues'],
  ['/reports', 'Reports'],
  ['/tickets', 'Tickets'],
  ['/method', 'Method and data'],
];

/** A 3x3 LED dot mark. Lit dots spell a small rising bar. */
function Mark() {
  const lit = new Set([2, 4, 5, 6, 7, 8]);
  return (
    <svg className="brand-mark" viewBox="0 0 30 30" aria-hidden="true" focusable="false">
      {Array.from({ length: 9 }, (_, i) => (
        <circle
          key={i}
          cx={5 + (i % 3) * 10}
          cy={5 + Math.floor(i / 3) * 10}
          r={3.6}
          className={lit.has(i) ? '' : 'off'}
        />
      ))}
    </svg>
  );
}

export function ResetButton({ compact = false }: { compact?: boolean }) {
  const { run } = useStore();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn btn-small" onClick={() => setOpen(true)}>
        <ArrowCounterClockwiseIcon weight="bold" aria-hidden="true" />
        {compact ? <span className="btn-label-long">Reset demo data</span> : 'Reset demo data'}
        {compact && <span className="sr-only">Reset demo data</span>}
      </button>
      <Confirm
        open={open}
        title="Reset demo data?"
        body={
          <p>
            This puts back the Cedarline demo year: tickets, work logs, annotations and automation plans.
            Anything you imported or edited in this browser goes.
          </p>
        }
        confirmLabel="Reset everything"
        danger
        onConfirm={() => void run((db) => resetDemo(db), 'Demo data restored.')}
        onClose={() => setOpen(false)}
      />
    </>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const { dataset, notices, dismiss } = useStore();
  const [menu, setMenu] = useState(false);
  const loc = useLocation();
  useEffect(() => setMenu(false), [loc.pathname]);
  useEffect(() => {
    // Move focus to the page heading on navigation, so screen reader users hear the new page.
    const h = document.querySelector<HTMLElement>('main h1');
    if (h && document.activeElement !== h && loc.pathname !== '/') {
      h.setAttribute('tabindex', '-1');
      h.focus({ preventScroll: true });
    }
  }, [loc.pathname]);

  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <header className="topbar">
        <div className="topbar-inner">
          <NavLink to="/" className="brand" aria-label="Service Desk Scorecard, home">
            <Mark />
            <span className="brand-text">
              <span className="brand-title">Service Desk Scorecard</span>
              <span className="brand-sub">Cedarline Health IT</span>
            </span>
          </NavLink>
          <button
            type="button"
            className="btn btn-icon menu-btn"
            aria-expanded={menu}
            aria-controls="main-nav"
            onClick={() => setMenu((m) => !m)}
          >
            {menu ? (
              <XIcon weight="bold" aria-hidden="true" />
            ) : (
              <ListIcon weight="bold" aria-hidden="true" />
            )}
            <span className="sr-only">Menu</span>
          </button>
          <nav aria-label="Main">
            <ul id="main-nav" className={`nav ${menu ? 'open' : ''}`}>
              {NAV.map(([to, label]) => (
                <li key={to}>
                  <NavLink to={to} end={to === '/'}>
                    {label}
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>
          <div className="topbar-right">
            <p className="snapshot">
              <strong>{dataset.source === 'demo' ? 'Demo data' : 'Imported data'}</strong>
              Snapshot {shortDay(dayKey(dataset.asOf))}, {stamp(dataset.asOf).split(', ')[1]}
            </p>
            <ResetButton compact />
          </div>
        </div>
      </header>
      <main id="main">{children}</main>
      <footer className="footer">
        <span>
          Cedarline Health is a fictional outpatient group. Every ticket, person and number here is synthetic.
          Data stays in this browser.
        </span>
        <span>
          Built by <a href="https://afthab-in.github.io/">Syed Afthab</a>
        </span>
      </footer>
      <div className="notices" aria-live="polite">
        {notices.map((n) => (
          <div
            key={n.id}
            className={`notice ${n.tone === 'error' ? 'error' : ''}`}
            role={n.tone === 'error' ? 'alert' : 'status'}
          >
            <span>{n.text}</span>
            <button
              type="button"
              className="btn btn-icon btn-small"
              onClick={() => dismiss(n.id)}
              aria-label="Dismiss"
            >
              <XIcon weight="bold" aria-hidden="true" />
            </button>
          </div>
        ))}
      </div>
    </>
  );
}
