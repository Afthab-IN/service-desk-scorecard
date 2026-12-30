import { useMemo } from 'react';
import { recurringIssues, type RecurringIssue } from '../domain/clusters';
import { weeklyTrend, type TicketFacts, type WeekPoint } from '../domain/metrics';
import { overlapDays, weeksBetween, type Period } from '../domain/periods';
import { addDays, dayStartUtc } from '../domain/time';
import { useStore } from './store';

const weeklyCache = new WeakMap<TicketFacts[], WeekPoint[]>();
const recurringCache = new WeakMap<object, RecurringIssue[]>();

/** Weekly series over the whole data window, computed once per data change and shared by pages. */
export function useWeekly(): WeekPoint[] {
  const { facts, dataset } = useStore();
  return useMemo(() => {
    const hit = weeklyCache.get(facts);
    if (hit) return hit;
    const weeks = weeksBetween(dataset.firstDay, dataset.lastDay).map((monday) => ({
      monday,
      start: dayStartUtc(monday),
      end: dayStartUtc(addDays(monday, 7)),
    }));
    const out = weeklyTrend(facts, weeks, dataset.asOf);
    weeklyCache.set(facts, out);
    return out;
  }, [facts, dataset]);
}

/** Recurring issues over the whole data window (a full year is what makes a pattern). */
export function useRecurring(): RecurringIssue[] {
  const { tickets, dataset } = useStore();
  return useMemo(() => {
    const hit = recurringCache.get(tickets);
    if (hit) return hit;
    const days = overlapDays(
      { firstDay: dataset.firstDay, lastDay: dataset.lastDay } as Period,
      dataset.firstDay,
      dataset.lastDay,
    );
    const out = recurringIssues(tickets, days, { minCount: days < 120 ? 4 : 8 });
    recurringCache.set(tickets, out);
    return out;
  }, [tickets, dataset]);
}

/** Days of the period that have data, for per-month rates. */
export function useCoveredDays(p: Period): number {
  const { dataset } = useStore();
  return overlapDays(p, dataset.firstDay, dataset.lastDay);
}
