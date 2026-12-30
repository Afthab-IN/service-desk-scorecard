import {
  addBusinessMs,
  cedarlineCalendar,
  isAfterHours,
  isBusinessDay,
  type ClinicCalendar,
} from '../domain/calendar';
import { rng, type Rng } from '../domain/prng';
import { HOUR, MINUTE, addDays, dayKey, dayStartLocal, fromLocal, weekdayOf } from '../domain/time';
import {
  AGENTS,
  CATEGORY_BY_ID,
  DEPARTMENTS,
  type Annotation,
  type CategoryId,
  type Channel,
  type Department,
  type Location,
  type Priority,
  type Ticket,
  type TicketEvent,
  type WorkLog,
} from '../domain/types';
import {
  CATEGORY_WEIGHT,
  CHANNEL_WEIGHT,
  DEPT_DEMAND,
  EVENTS,
  ISSUES,
  LEAVER_WAVES,
  ONBOARDING_WAVES,
  ONE_OFFS,
  inWave,
  type IssueDef,
} from './catalog';

import { AS_OF, DATA_FIRST_DAY, DATA_LAST_DAY, SEED } from './window';

export { AS_OF, DATA_FIRST_DAY, DATA_LAST_DAY, SEED };

export function demoCalendar(): ClinicCalendar {
  return cedarlineCalendar([2025, 2026, 2027]);
}

export interface StaffMember {
  name: string;
  department: Department;
  location: Location;
}

const FIRST = (
  'Aaliyah Abel Adaeze Aiko Alejandro Amara Andre Anika Arjun Beatriz Bilal Brianna Caleb Camila Chen Chioma ' +
  'Cody Dalia Darnell Deepa Diego Elena Elijah Esperanza Farah Felix Gabriela Grace Hana Hector Ingrid Isaac ' +
  'Jamal Janelle Javier Jin Joaquin Kaito Kalani Keanu Laila Latoya Leon Lucia Malik Mariam Mateo Maya Mei ' +
  'Mohammed Nadia Naomi Nikhil Noor Olivia Omar Paloma Quentin Rahul Rosa Ruth Samira Santiago Selin Shauna ' +
  'Sofia Tariq Tessa Thanh Tobias Uma Valentina Wesley Ximena Yara Yusuf Zainab Zoe Hollis Wren Tamsin'
).split(' ');
const LAST = (
  'Abernathy Acosta Adeyemi Bauer Bello Brennan Calloway Castillo Chaudhry Coleman Dang Delgado Dubois Ellison ' +
  'Escobar Farouk Fitzgerald Gallagher Garza Greer Haddad Hargrove Holloway Ibarra Iwu Jansen Kaur Kimura ' +
  'Kowalski Lambert Larkin Lindqvist Lozano Mabry Mahmoud Marquez McAllister Mensah Moreau Nakamura Navarro ' +
  'Nguyen Novak Oduya Okonkwo Ostrowski Pacheco Patel Petrov Quintero Rasmussen Reyes Rinaldi Rowe Sandoval ' +
  'Santos Shah Sorensen Stroud Takahashi Thibodeaux Toussaint Underwood Varga Vasquez Whitaker Winslow Yamada ' +
  'Yilmaz Zamora Zhou Ashby Carrow Pruitt Tolliver'
).split(' ');

const CLINICS: readonly Location[] = [
  'Asheville',
  'Charlotte',
  'Durham',
  'Greenville',
  'Knoxville',
  'Roanoke',
  'Chattanooga',
  'Spartanburg',
  'Boone',
];

/** 162 staff, placed the way the group is actually staffed. */
export function buildRoster(r: Rng): StaffMember[] {
  const plan: [Department, [Location, number][]][] = [
    [
      'Clinical',
      [
        ['Asheville', 14],
        ['Charlotte', 9],
        ['Durham', 9],
        ['Greenville', 8],
        ['Knoxville', 8],
        ['Roanoke', 8],
        ['Chattanooga', 8],
        ['Spartanburg', 7],
        ['Boone', 7],
      ],
    ],
    ['Front Desk', CLINICS.map((c) => [c, 3] as [Location, number])],
    [
      'Billing and Revenue Cycle',
      [
        ['Asheville', 12],
        ['Remote', 10],
      ],
    ],
    [
      'Care Coordination',
      [
        ['Asheville', 4],
        ['Charlotte', 2],
        ['Durham', 2],
        ['Knoxville', 2],
        ['Roanoke', 2],
      ],
    ],
    ['HR', [['Asheville', 5]]],
    ['Finance', [['Asheville', 6]]],
    ['IT', [['Asheville', 3]]],
    [
      'Leadership',
      [
        ['Asheville', 6],
        ['Charlotte', 1],
        ['Durham', 1],
        ['Knoxville', 1],
      ],
    ],
  ];
  const used = new Set<string>(AGENTS.map((a) => a.name));
  const out: StaffMember[] = [];
  for (const [department, places] of plan) {
    for (const [location, n] of places) {
      for (let i = 0; i < n; i++) {
        if (department === 'IT') {
          out.push({
            name: AGENTS[out.filter((s) => s.department === 'IT').length]!.name,
            department,
            location,
          });
          continue;
        }
        let name: string;
        do name = `${r.pick(FIRST)} ${r.pick(LAST)}`;
        while (used.has(name));
        used.add(name);
        out.push({ name, department, location });
      }
    }
  }
  return out;
}

/** Hour-of-day weights (Eastern). Weekday after-hours share comes out near 12%. */
const HOURS_WEEKDAY = [
  0.1, 0.05, 0.05, 0.05, 0.1, 0.3, 1.2, 2.6, 9, 10, 8.5, 7, 6, 7.5, 7, 6.2, 5.4, 4.2, 1.8, 1.3, 0.9, 0.6, 0.4,
  0.2,
];
const HOURS_SATURDAY = [
  0.05, 0, 0, 0, 0, 0.1, 0.5, 1.5, 6, 6, 5, 4, 1.5, 1, 0.8, 0.6, 0.5, 0.4, 0.4, 0.3, 0.3, 0.2, 0.1, 0.05,
];
const HOURS_CLOSED = [
  0.1, 0.05, 0.05, 0.05, 0.05, 0.1, 0.3, 0.6, 1.2, 1.5, 1.5, 1.3, 1.2, 1.2, 1.1, 1, 1, 1, 1.1, 1.3, 1.3, 1,
  0.6, 0.3,
];

const DOW_MULT = [0.06, 1.36, 1.08, 1.0, 0.95, 0.82, 0.3];
const BASE_PER_DAY = 13.6;

function lastBusinessDays(cal: ClinicCalendar, day: string, n: number): boolean {
  // True when `day` is one of the last n business days of its month.
  if (!isBusinessDay(cal, day) || weekdayOf(day) === 6) return false;
  let count = 0;
  for (let d = addDays(day, 1); d.slice(0, 7) === day.slice(0, 7); d = addDays(d, 1))
    if (isBusinessDay(cal, d) && weekdayOf(d) !== 6) count++;
  return count < n;
}

function dayMultiplier(cal: ClinicCalendar, day: string): number {
  let m = DOW_MULT[weekdayOf(day)]!;
  if (cal.holidays.has(day)) m = 0.1;
  else if (cal.holidays.has(addDays(day, -1)) || cal.holidays.has(addDays(day, -3)))
    m *= weekdayOf(day) === 1 || weekdayOf(day) === 2 ? 1.2 : 1;
  const month = Number(day.slice(5, 7));
  if (month <= 2 || month >= 11) m *= 1.07; // respiratory season: more temp staff, more volume
  if (day >= '2026-12-21') m *= 0.72;
  if (day === '2026-12-24' || day === '2026-12-31') m *= 0.6;
  return m;
}

function categoryMultiplier(cal: ClinicCalendar, cat: CategoryId, day: string): number {
  let m = 1;
  const monthEnd = lastBusinessDays(cal, day, 3);
  if (monthEnd && (cat === 'ehr' || cat === 'vpn')) m *= 1.35;
  if (monthEnd && cat === 'email') m *= 1.15;
  if (cat === 'starter' && inWave(day, ONBOARDING_WAVES)) m *= 4.5;
  if ((cat === 'mfa' || cat === 'hardware') && inWave(day, ONBOARDING_WAVES)) m *= 1.25;
  if (cat === 'leaver' && inWave(day, LEAVER_WAVES)) m *= 3;
  if (cat === 'phone') {
    if (day >= EVENTS.softphoneMigration[0] && day <= EVENTS.softphoneMigration[1]) m *= 3.2;
    else if (day > EVENTS.softphoneMigration[1] && day <= '2026-03-20') m *= 1.5;
  }
  if (cat === 'mfa' && day >= EVENTS.mfaSelfService) m *= 0.38;
  if (cat === 'ehr' && day === EVENTS.ehrOutage) m *= 3.5; // everyone calls during the outage
  return m;
}

function issueWeight(issue: IssueDef, day: string, monthEnd: boolean): number {
  let w = issue.w * (issue.boost ? issue.boost(day) : 1);
  if (monthEnd && (issue.key === 'ehr-access' || issue.key === 'mail-shared')) w *= 2.5;
  return w;
}

/** Desk improvement over the year: 1.35 in January, 0.75 by late December. */
function improvement(day: string): number {
  const doy = Math.round((dayStartLocal(day) - dayStartLocal(DATA_FIRST_DAY)) / (24 * HOUR));
  return 1.35 - 0.6 * (doy / 364);
}

function progress(day: string): number {
  return (dayStartLocal(day) - dayStartLocal(DATA_FIRST_DAY)) / (364 * 24 * HOUR);
}

function pickTime(r: Rng, cal: ClinicCalendar, day: string): number {
  const dow = weekdayOf(day);
  const weights =
    cal.holidays.has(day) || dow === 0 ? HOURS_CLOSED : dow === 6 ? HOURS_SATURDAY : HOURS_WEEKDAY;
  const hours = weights.map((w, h) => ({ h, w }));
  const { h } = r.weighted(hours, (x) => x.w);
  return fromLocal(dayStartLocal(day) + h * HOUR + r.int(0, 59) * MINUTE);
}

function pickAgent(r: Rng, cat: CategoryId, priority: Priority): string {
  if (priority === 'P1' && r.chance(0.4)) return 'ra';
  const tech = cat === 'hardware' || cat === 'wifi' || cat === 'vpn' || cat === 'starter' || cat === 'leaver';
  return r.weighted(AGENTS, (a) => (a.id === 'ib' ? (tech ? 35 : 70) : a.id === 'mb' ? (tech ? 55 : 20) : 10))
    .id;
}

interface Draft {
  created: number;
  issue: IssueDef | null;
  cat: CategoryId;
  title: string;
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** Builds the event log for one ticket. Times after the snapshot are cut off later. */
function simulate(
  r: Rng,
  cal: ClinicCalendar,
  d: Draft,
  priority: Priority,
  channel: Channel,
  agent: string,
): Omit<
  Ticket,
  'id' | 'title' | 'category' | 'channel' | 'priority' | 'requester' | 'department' | 'location' | 'assignee'
> {
  const day = dayKey(d.created);
  const k = improvement(day);
  const prog = progress(day);
  const issue = d.issue;
  const isRequest = CATEGORY_BY_ID[d.cat].type === 'request';
  const p1 = priority === 'P1';
  const after = (start: number, ms: number) => (p1 ? start + ms : addBusinessMs(cal, start, ms));
  const events: TicketEvent[] = [
    {
      at: d.created,
      type: 'created',
      by: channel === 'walkup' || channel === 'remote' ? agent : 'requester',
    },
  ];

  // First response.
  let respMin: number;
  if (channel === 'walkup' || channel === 'remote') respMin = r.int(0, 3);
  else if (p1) respMin = clamp(r.lognormal(6, 0.5), 1, 40);
  else {
    const med =
      { P1: 6, P2: 14, P3: 40, P4: 80 }[priority] *
      k *
      (channel === 'chat' ? 0.5 : channel === 'email' ? 1.4 : 1);
    respMin = clamp(r.lognormal(med, 0.85), 1, priority === 'P4' ? 1600 : 900);
  }
  const responded = after(d.created, respMin * MINUTE);
  if (channel !== 'walkup' && channel !== 'remote')
    events.push({ at: responded, type: 'responded', by: agent });

  const res = issue
    ? r.weighted(issue.res, (x) => x.p)
    : { code: r.pick(['fixed', 'how-to', 'workaround'] as const), note: 'Resolved' };
  const workRange = issue?.work ?? [10, 30];
  let work = r.int(workRange[0], workRange[1]);
  const fcrBase = isRequest ? 0 : (issue?.fcr ?? 0.45) * (0.85 + 0.32 * prog);
  let contacts = 1;
  let escalated = false;
  let resolvedAt: number;
  let resolvedBy = agent;

  if (r.chance(Math.min(0.95, fcrBase))) {
    resolvedAt = p1 ? responded + work * MINUTE : addBusinessMs(cal, responded, work * MINUTE);
  } else {
    contacts = r.int(2, 4);
    escalated = r.chance(issue?.esc ?? 0.05);
    const ttrMed =
      (issue?.ttr ?? 4) *
      2.4 *
      k *
      k *
      (priority === 'P2' ? 0.55 : priority === 'P4' ? 1.4 : 1) *
      (escalated ? 2.4 : 1);
    const totalH = p1
      ? clamp(r.lognormal(1.6, 0.55), 0.4, 9)
      : clamp(r.lognormal(ttrMed, 0.95), 0.25, isRequest ? 80 : 160);
    work += r.int(5, 25) * (contacts - 1);
    const split = r.next() * 0.6;
    let t = after(responded, totalH * split * HOUR);
    events.push({ at: t, type: 'note', by: agent });
    if (!p1 && r.chance(issue?.wait ?? 0.3)) {
      events.push({ at: t, type: 'waiting', by: agent });
      if (r.chance(0.1)) {
        // No reply: the desk closes it after three clinic days.
        resolvedAt = addBusinessMs(cal, t, 30 * HOUR);
        resolvedBy = 'system';
        events.push({ at: resolvedAt, type: 'resolved', by: 'system' });
        return finish(
          r,
          cal,
          events,
          resolvedAt,
          resolvedBy,
          agent,
          contacts,
          escalated,
          { code: 'no-fault', note: 'Closed after no reply' },
          work,
          issue,
          prog,
        );
      }
      const waitH = clamp(r.lognormal(6, 1.1), 0.3, 160);
      t += waitH * HOUR;
      events.push({ at: t, type: 'resumed', by: 'requester' });
    }
    resolvedAt = after(t, totalH * (1 - split) * HOUR);
  }
  events.push({ at: resolvedAt, type: 'resolved', by: resolvedBy });
  return finish(r, cal, events, resolvedAt, resolvedBy, agent, contacts, escalated, res, work, issue, prog);
}

function finish(
  r: Rng,
  cal: ClinicCalendar,
  events: TicketEvent[],
  resolvedAt: number,
  resolvedBy: string,
  agent: string,
  contacts: number,
  escalated: boolean,
  resolution: NonNullable<Ticket['resolution']>,
  work: number,
  issue: IssueDef | null,
  prog: number,
) {
  const reopenP = (issue?.reopen ?? 0.075) * (1.3 - 0.75 * prog);
  if (resolvedBy !== 'system' && r.chance(reopenP)) {
    const reopenAt = addBusinessMs(cal, resolvedAt, clamp(r.lognormal(8, 0.9), 0.5, 40) * HOUR);
    events.push({ at: reopenAt, type: 'reopened', by: 'requester' });
    const resp = addBusinessMs(cal, reopenAt, clamp(r.lognormal(35, 0.7), 3, 400) * MINUTE);
    events.push({ at: resp, type: 'responded', by: agent });
    events.push({
      at: addBusinessMs(cal, resp, clamp(r.lognormal(2, 0.8), 0.2, 20) * HOUR),
      type: 'resolved',
      by: agent,
    });
    contacts += 1;
    work += r.int(10, 25);
  }
  return { events, contacts, escalated, resolution, workMinutes: work };
}

function fillTitle(r: Rng, title: string, location: Location): string {
  const loc = location === 'Remote' ? r.pick(CLINICS) : location;
  return title.replace('{loc}', loc);
}

export interface SeedData {
  tickets: Ticket[];
  /** Ticket id to the planted issue it came from (tests use this to score the clustering). */
  issueOf: Record<string, string>;
  workLogs: WorkLog[];
  annotations: Annotation[];
  roster: StaffMember[];
}

/** Hand-placed open tickets so the backlog has the long-running cases every desk has. */
function plantedBacklog(): Omit<Ticket, 'id'>[] {
  const at = (day: string, h: number, m = 0) => fromLocal(dayStartLocal(day) + h * HOUR + m * MINUTE);
  return [
    {
      title: 'Fax to ChartWell integration dropping pages at Boone',
      category: 'ehr',
      channel: 'email',
      priority: 'P2',
      requester: 'Tamsin Ellison',
      department: 'Front Desk',
      location: 'Boone',
      assignee: 'ra',
      events: [
        { at: at('2026-12-01', 9, 12), type: 'created', by: 'requester' },
        { at: at('2026-12-01', 9, 40), type: 'responded', by: 'ra' },
        { at: at('2026-12-02', 11, 5), type: 'note', by: 'ra' },
        { at: at('2026-12-09', 15, 30), type: 'note', by: 'ra' },
      ],
      contacts: 4,
      escalated: true,
      resolution: null,
      workMinutes: 140,
    },
    {
      title: 'Leaver laptop not returned, Spartanburg',
      category: 'leaver',
      channel: 'email',
      priority: 'P3',
      requester: 'Ingrid Haddad',
      department: 'HR',
      location: 'Asheville',
      assignee: 'mb',
      events: [
        { at: at('2026-12-04', 10, 20), type: 'created', by: 'requester' },
        { at: at('2026-12-04', 11, 2), type: 'responded', by: 'mb' },
        { at: at('2026-12-07', 9, 15), type: 'waiting', by: 'mb' },
      ],
      contacts: 3,
      escalated: false,
      resolution: null,
      workMinutes: 35,
    },
    {
      title: 'Replacement dictation mic on backorder',
      category: 'hardware',
      channel: 'chat',
      priority: 'P3',
      requester: 'Darnell Okonkwo',
      department: 'Clinical',
      location: 'Roanoke',
      assignee: 'mb',
      events: [
        { at: at('2026-12-10', 13, 45), type: 'created', by: 'requester' },
        { at: at('2026-12-10', 14, 0), type: 'responded', by: 'mb' },
        { at: at('2026-12-11', 10, 30), type: 'note', by: 'mb' },
      ],
      contacts: 2,
      escalated: true,
      resolution: null,
      workMinutes: 30,
    },
    {
      title: 'Badge reader intermittent at Roanoke side door',
      category: 'hardware',
      channel: 'email',
      priority: 'P3',
      requester: 'Paloma Reyes',
      department: 'Clinical',
      location: 'Roanoke',
      assignee: 'mb',
      events: [
        { at: at('2026-12-14', 8, 25), type: 'created', by: 'requester' },
        { at: at('2026-12-14', 9, 50), type: 'responded', by: 'mb' },
        { at: at('2026-12-16', 16, 10), type: 'note', by: 'mb' },
      ],
      contacts: 3,
      escalated: true,
      resolution: null,
      workMinutes: 55,
    },
  ].map((t) => ({ ...t, events: t.events.filter((e) => e.at <= AS_OF) })) as Omit<Ticket, 'id'>[];
}

export function generateSeed(seed = SEED): SeedData {
  const r = rng(seed);
  const cal = demoCalendar();
  const roster = buildRoster(r);
  const drafts: Draft[] = [];

  for (let day = DATA_FIRST_DAY; day <= DATA_LAST_DAY; day = addDays(day, 1)) {
    const dm = dayMultiplier(cal, day);
    const monthEnd = lastBusinessDays(cal, day, 3);
    const totalW = Object.values(CATEGORY_WEIGHT).reduce((s, w) => s + w, 0);
    for (const cat of Object.keys(CATEGORY_WEIGHT) as CategoryId[]) {
      const mean = BASE_PER_DAY * dm * (CATEGORY_WEIGHT[cat] / totalW) * categoryMultiplier(cal, cat, day);
      const n = r.poisson(mean);
      const issues = ISSUES.filter((i) => i.cat === cat);
      for (let i = 0; i < n; i++) {
        const created = pickTime(r, cal, day);
        if (created > AS_OF) continue;
        if (r.chance(0.06)) {
          drafts.push({ created, issue: null, cat, title: r.pick(ONE_OFFS[cat]) });
          continue;
        }
        const issue = r.weighted(issues, (x) => issueWeight(x, day, monthEnd));
        if (issueWeight(issue, day, monthEnd) <= 0) continue;
        drafts.push({ created, issue, cat, title: r.pick(issue.titles) });
      }
    }
  }
  drafts.sort((a, b) => a.created - b.created);

  const byDept = new Map<Department, StaffMember[]>();
  for (const s of roster) byDept.set(s.department, [...(byDept.get(s.department) ?? []), s]);

  const tickets: (Omit<Ticket, 'id'> & { issue?: string })[] = [];
  for (const d of drafts) {
    const day = dayKey(d.created);
    const monthEnd = lastBusinessDays(cal, day, 3);
    const demand = DEPT_DEMAND[d.cat];
    const dept = r.weighted(DEPARTMENTS, (dep) => {
      const base = d.cat === 'starter' || d.cat === 'leaver' ? (demand[dep] ?? 0) : (demand[dep] ?? 1);
      const billingBoost =
        monthEnd &&
        dep === 'Billing and Revenue Cycle' &&
        (d.cat === 'ehr' || d.cat === 'vpn' || d.cat === 'email')
          ? 2
          : 1;
      return byDept.get(dep)!.length * base * billingBoost;
    });
    const person = r.pick(byDept.get(dept)!);
    const priority: Priority = d.issue
      ? r.weighted(['P1', 'P2', 'P3', 'P4'] as const, (p) => d.issue!.pr[Number(p[1]) - 1]!)
      : r.weighted(['P2', 'P3', 'P4'] as const, (p) => (p === 'P2' ? 8 : p === 'P3' ? 70 : 22));
    const cw = CHANNEL_WEIGHT[d.cat];
    const onsite = person.location === 'Asheville' ? 1 : person.location === 'Remote' ? 0 : 0.22;
    const afterHours = isAfterHours(cal, d.created);
    const channel = r.weighted(['chat', 'email', 'remote', 'walkup'] as const, (c) =>
      c === 'walkup'
        ? afterHours
          ? 0
          : cw.walkup * onsite
        : c === 'remote' && afterHours
          ? cw.remote * 0.3
          : cw[c],
    );
    const agent = pickAgent(r, d.cat, priority);
    const sim = simulate(r, cal, d, priority, channel, agent);
    // Desk tools record to the minute; keep the demo data on whole minutes so exports round-trip exactly.
    const events = sim.events
      .map((e) => ({ ...e, at: Math.round(e.at / MINUTE) * MINUTE }))
      .filter((e) => e.at <= AS_OF);
    const resolved = events.some(
      (e, i) => e.type === 'resolved' && !events.slice(i + 1).some((x) => x.type === 'reopened'),
    );
    tickets.push({
      title: d.issue ? fillTitle(r, d.title, person.location) : d.title,
      category: d.cat,
      channel,
      priority,
      requester: person.name,
      department: dept,
      location: person.location,
      assignee: agent,
      events,
      contacts: sim.contacts,
      escalated: sim.escalated,
      resolution: resolved ? sim.resolution : null,
      workMinutes: sim.workMinutes,
      issue: d.issue?.key ?? `one-off:${d.title}`,
    });
  }

  tickets.push(...plantedBacklog());
  tickets.sort((a, b) => a.events[0]!.at - b.events[0]!.at);
  const issueOf: Record<string, string> = {};
  const withIds: Ticket[] = tickets.map(({ issue, ...t }, i) => {
    const id = `SD-${24001 + i}`;
    issueOf[id] = issue ?? 'planted';
    return { id, ...t };
  });

  return {
    tickets: withIds,
    issueOf,
    workLogs: seedWorkLogs(r, cal),
    annotations: seedAnnotations(),
    roster,
  };
}

export function seedAnnotations(): Annotation[] {
  const a: [string, string, Annotation['kind']][] = [
    ['2026-01-05', 'January onboarding wave', 'people'],
    [EVENTS.softphoneMigration[0], 'Softphone migration starts', 'change'],
    [EVENTS.ehrUpgrade, 'ChartWell EHR upgrade', 'change'],
    [EVENTS.meshRollout[0], 'VPN replaced by mesh network', 'change'],
    ['2026-06-01', 'Summer onboarding wave', 'people'],
    [EVENTS.ehrOutage, 'ChartWell outage, 3 hours', 'incident'],
    [EVENTS.mfaSelfService, 'Self-service MFA reset live', 'change'],
    ['2026-09-08', 'Fall onboarding wave', 'people'],
    [EVENTS.wifiRefresh[0], 'Wi-Fi refresh, Knoxville and Chattanooga', 'change'],
    [EVENTS.labelPrinters, 'Front desk label printers replaced', 'change'],
  ];
  return a.map(([day, label, kind], i) => ({ id: `AN-${String(i + 1).padStart(2, '0')}`, day, label, kind }));
}

const LOG_POOLS: Record<string, string[]> = {
  ib: [
    'Updated the scan to ChartWell troubleshooting article',
    'Cleared the billing shared mailbox permissions review',
    'Restocked the loaner laptop shelf',
    'Ran the weekly MFA enrollment report',
    'Tested the Asheville badge readers after the controller update',
    'Called back two requesters on reopened tickets',
    'Reviewed chat transcripts for knowledge article gaps',
    'Walked the Asheville front desk through the new check-in printer',
  ],
  mb: [
    'Patched front desk PCs at {loc}',
    "Imaged laptops for next week's starters",
    'Reviewed failed backups and re-ran two jobs',
    'Replaced UPS batteries in the {loc} network closet',
    'Pushed the updated Wi-Fi profile to clinic tablets',
    'Retired two old laptops and wiped them',
    'Checked switch firmware levels across clinics',
    'Swapped a failing access point at {loc}',
  ],
  ra: [
    'Vendor call with ChartWell about the interface queue',
    'Budget review with Finance for hardware refresh',
    'Wrote the monthly service desk summary for leadership',
    'Access review sign-off with HR',
    'Interviewed for the part-time desk role',
    'Contract renewal call with Northgate Billing Services',
  ],
};

const EVENT_LOGS: [from: string, to: string, agent: string, text: string][] = [
  ['2026-01-05', '2026-01-16', 'mb', 'Onboarding: built and enrolled laptops for January starters'],
  ['2026-02-09', '2026-02-27', 'ib', 'Softphone migration: moved users at {loc}'],
  ['2026-02-09', '2026-02-27', 'mb', 'Softphone migration: headset swaps at {loc}'],
  ['2026-03-13', '2026-03-13', 'ra', 'ChartWell upgrade go/no-go call with the vendor'],
  ['2026-03-16', '2026-03-18', 'ib', 'ChartWell upgrade floor support at {loc}'],
  ['2026-05-04', '2026-05-29', 'mb', 'Mesh network rollout at {loc}'],
  ['2026-06-01', '2026-06-19', 'mb', 'Onboarding: laptops and badges for summer starters'],
  ['2026-07-21', '2026-07-21', 'ra', 'ChartWell outage bridge and clinic updates'],
  ['2026-07-22', '2026-07-22', 'ra', 'ChartWell outage review with the vendor'],
  ['2026-07-27', '2026-07-31', 'ib', 'Self-service MFA reset: tested with the HR pilot group'],
  ['2026-08-03', '2026-08-04', 'ib', 'Self-service MFA reset launch, sent staff instructions'],
  ['2026-09-08', '2026-09-25', 'mb', 'Onboarding: laptops and badges for fall starters'],
  ['2026-10-05', '2026-10-09', 'mb', 'Wi-Fi refresh: access point swaps at Knoxville and Chattanooga'],
  ['2026-11-16', '2026-11-20', 'mb', 'Label printer replacement at {loc}'],
];

function seedWorkLogs(r: Rng, cal: ClinicCalendar): WorkLog[] {
  const logs: WorkLog[] = [];
  for (let day = DATA_FIRST_DAY; day <= DATA_LAST_DAY; day = addDays(day, 1)) {
    const dow = weekdayOf(day);
    if (dow === 0 || dow === 6 || !isBusinessDay(cal, day)) continue;
    const patchWeek = (() => {
      const d = Number(day.slice(8, 10));
      return d >= 8 && d <= 18 && dow >= 2 && dow <= 4;
    })();
    for (const agent of AGENTS) {
      const items: string[] = [];
      for (const [a, b, who, text] of EVENT_LOGS)
        if (who === agent.id && day >= a && day <= b) items.push(text.replace('{loc}', r.pick(CLINICS)));
      const extra = r.int(0, agent.id === 'ra' ? 2 : 1);
      for (let i = 0; i < extra; i++) {
        const t = r.pick(LOG_POOLS[agent.id]!).replace('{loc}', r.pick(CLINICS));
        if (!items.includes(t)) items.push(t);
      }
      // The snapshot day opens the EOD page, so make sure it shows a work bullet (no random draw, so the rest of the seed is unchanged).
      if (day === DATA_LAST_DAY && items.length === 0)
        items.push(LOG_POOLS[agent.id]![0]!.replace('{loc}', 'Asheville'));
      if (agent.id === 'mb' && patchWeek && dow === 2 && Number(day.slice(8, 10)) <= 14)
        items.unshift('Patch Tuesday: reviewed and approved updates');
      const onboarding = inWave(day, ONBOARDING_WAVES);
      const endpointItems =
        agent.id === 'mb'
          ? r.int(2, 7) + (patchWeek ? r.int(3, 6) : 0) + (onboarding ? r.int(2, 5) : 0)
          : agent.id === 'ib'
            ? r.int(0, 3) + (onboarding ? r.int(1, 3) : 0)
            : r.int(0, 1);
      logs.push({ key: `${agent.id}:${day}`, agent: agent.id, day, endpointItems, items: items.slice(0, 3) });
    }
  }
  return logs;
}
