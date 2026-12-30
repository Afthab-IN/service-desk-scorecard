import { lazy, Suspense, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { StoreProvider, useStore } from './app/store';
import { Overview } from './pages/Overview';
import { Empty, Skeleton } from './ui/kit';
import { ResetButton, Shell } from './ui/Shell';

const Trends = lazy(() => import('./pages/Trends').then((m) => ({ default: m.Trends })));
const Recurring = lazy(() => import('./pages/Recurring').then((m) => ({ default: m.Recurring })));
const Eod = lazy(() => import('./pages/Eod').then((m) => ({ default: m.Eod })));
const Leadership = lazy(() => import('./pages/Leadership').then((m) => ({ default: m.Leadership })));
const Tickets = lazy(() => import('./pages/Tickets').then((m) => ({ default: m.Tickets })));
const TicketDetail = lazy(() => import('./pages/TicketDetail').then((m) => ({ default: m.TicketDetail })));
const Method = lazy(() => import('./pages/Method').then((m) => ({ default: m.Method })));
const NotFound = lazy(() => import('./pages/NotFound').then((m) => ({ default: m.NotFound })));

function Gate({ children }: { children: ReactNode }) {
  const { status, error, tickets } = useStore();
  if (status === 'error')
    return (
      <Empty title="The scorecard could not open its data">
        <p>
          This browser refused local storage ({error}). Private windows in some browsers block IndexedDB. Try a normal window, or reset
          the demo data.
        </p>
        <p className="mt">
          <ResetButton />
        </p>
      </Empty>
    );
  if (status === 'loading') return <Skeleton />;
  if (tickets.length === 0)
    return (
      <Empty title="No tickets loaded">
        <p>Import a CSV on Method and data, or reset to the demo year.</p>
        <p className="mt">
          <ResetButton />
        </p>
      </Empty>
    );
  return <Suspense fallback={<Skeleton />}>{children}</Suspense>;
}

export function App() {
  return (
    <BrowserRouter>
      <StoreProvider>
        <Shell>
          <Gate>
            <Routes>
              <Route path="/" element={<Overview />} />
              <Route path="/trends" element={<Trends />} />
              <Route path="/recurring" element={<Recurring />} />
              <Route path="/reports" element={<Navigate to="/reports/eod" replace />} />
              <Route path="/reports/eod" element={<Eod />} />
              <Route path="/reports/leadership" element={<Leadership />} />
              <Route path="/tickets" element={<Tickets />} />
              <Route path="/tickets/:id" element={<TicketDetail />} />
              <Route path="/method" element={<Method />} />
              <Route path="*" element={<NotFound />} />
            </Routes>
          </Gate>
        </Shell>
      </StoreProvider>
    </BrowserRouter>
  );
}
