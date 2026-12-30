import { CATEGORY_BY_ID, LOCATIONS, type CategoryId, type ResolutionCode, type Ticket } from './types';

/**
 * Recurring issue detection.
 *
 * Titles are reduced to normalised tokens (lower case, synonyms folded, location names, numbers,
 * months and stop words removed, and tokens seen in fewer than three tickets dropped so names and
 * asset tags do not count). Within one category, tickets are taken in creation order and each joins
 * the cluster whose signature (tokens held by at least half its members) it overlaps most, if the
 * overlap coefficient |A and B| / min(|A|, |B|) is at least 0.6 and they share at least two tokens
 * (one when either side has a single token). Otherwise the ticket starts a new cluster.
 */

const STOP = new Set(
  (
    'a an the to for in on at of and or is are was were be been being my our your her his their its it ' +
    'this that these those from with not no nor after again still keeps keep keeps today tomorrow morning ' +
    'afternoon please help need needs can get gets getting got up out all any some when will just every ' +
    'since than then there here by as into via about while during between me we they he she them us ' +
    'jan feb mar apr may jun jul aug sep sept oct nov dec january february march april june july august ' +
    'september october november december mon tue wed thu fri sat sun monday tuesday wednesday thursday ' +
    'friday saturday sunday starts start starting new call calls caller callers calling'
  ).split(/\s+/),
);

const LOCATION_TOKENS = new Set(LOCATIONS.map((l) => l.toLowerCase()));

/** Phrase-level rewrites applied before splitting. */
const PHRASES: [RegExp, string][] = [
  [
    /\bcan(?:'|’)?t\b|\bcannot\b|\bcan not\b|\bunable to\b|\bwon(?:'|’)?t\b|\bdoesn(?:'|’)?t\b|\bisn(?:'|’)?t\b/g,
    ' cannot ',
  ],
  [/\blog(?:ging)? ?in\b|\bsign(?:ing)? ?in\b|\blogon\b|\blog on\b/g, ' login '],
  [/\bwi-?fi\b|\bwireless\b/g, ' wifi '],
  [/\be-?mail\b/g, ' email '],
  [/\bnot working\b|\bnot responding\b/g, ' fail '],
  [/\blocked out\b|\block(?:ed)?out\b/g, ' lock '],
];

/** Word-level synonyms and stems. */
const WORDS: Record<string, string> = {
  scanner: 'scan',
  scanners: 'scan',
  scans: 'scan',
  scanning: 'scan',
  scanned: 'scan',
  printer: 'print',
  printers: 'print',
  printing: 'print',
  prints: 'print',
  printed: 'print',
  failing: 'fail',
  failed: 'fail',
  fails: 'fail',
  failure: 'fail',
  broken: 'fail',
  error: 'fail',
  errors: 'fail',
  locked: 'lock',
  lockout: 'lock',
  locks: 'lock',
  passwords: 'password',
  pw: 'password',
  phones: 'phone',
  softphone: 'phone',
  softphones: 'phone',
  dropping: 'drop',
  drops: 'drop',
  dropped: 'drop',
  disconnect: 'drop',
  disconnects: 'drop',
  disconnecting: 'drop',
  disconnected: 'drop',
  laptops: 'laptop',
  monitors: 'monitor',
  labels: 'label',
  tokens: 'token',
  codes: 'code',
  prompts: 'prompt',
  prompting: 'prompt',
  offline: 'down',
  outage: 'down',
  mailbox: 'mailbox',
  mailboxes: 'mailbox',
  accounts: 'account',
  devices: 'device',
  reset: 'reset',
  resets: 'reset',
  resetting: 'reset',
  slow: 'slow',
  slowness: 'slow',
  showing: 'show',
  shows: 'show',
  missing: 'missing',
  jammed: 'jam',
  jams: 'jam',
  jamming: 'jam',
  docking: 'dock',
  docks: 'dock',
  detecting: 'detect',
  detects: 'detect',
  monitor: 'monitor',
  opening: 'open',
  opens: 'open',
  connection: 'connect',
  connecting: 'connect',
  connects: 'connect',
  hear: 'audio',
  tablets: 'tablet',
  joining: 'connect',
  join: 'connect',
  labs: 'lab',
  reading: 'read',
  reads: 'read',
  sound: 'audio',
};

/** Normalised token list for a title (duplicates removed, order kept). */
export function tokenize(title: string): string[] {
  let s = ` ${title.toLowerCase()} `;
  for (const [re, rep] of PHRASES) s = s.replace(re, rep);
  const out: string[] = [];
  for (const raw of s.split(/[^a-z0-9']+/)) {
    const w0 = raw.replace(/'/g, '');
    if (!w0 || /\d/.test(w0) || w0.length < 2) continue;
    if (STOP.has(w0) || LOCATION_TOKENS.has(w0)) continue;
    const w = WORDS[w0] ?? w0;
    if (STOP.has(w)) continue;
    if (!out.includes(w)) out.push(w);
  }
  return out;
}

export function overlapCoefficient(
  a: readonly string[],
  b: readonly string[],
): { score: number; shared: number } {
  if (a.length === 0 || b.length === 0) return { score: 0, shared: 0 };
  const set = new Set(b);
  let shared = 0;
  for (const x of a) if (set.has(x)) shared++;
  return { score: shared / Math.min(a.length, b.length), shared };
}

export interface ClusterOptions {
  threshold?: number;
  minDocFreq?: number;
}

interface Working {
  category: CategoryId;
  members: Ticket[];
  freq: Map<string, number>;
  signature: string[];
}

function signatureOf(w: Working): string[] {
  const half = w.members.length / 2;
  const sig: string[] = [];
  for (const [tok, n] of w.freq) if (n >= half) sig.push(tok);
  return sig.sort();
}

export interface RawCluster {
  category: CategoryId;
  signature: string[];
  members: Ticket[];
}

/** Groups tickets into clusters of similar titles within each category. Deterministic. */
export function clusterTickets(tickets: readonly Ticket[], opts: ClusterOptions = {}): RawCluster[] {
  const threshold = opts.threshold ?? 0.6;
  const minDf = opts.minDocFreq ?? 3;
  const tokens = new Map<string, string[]>();
  const df = new Map<string, number>();
  for (const t of tickets) {
    const toks = tokenize(t.title);
    tokens.set(t.id, toks);
    for (const x of toks) df.set(x, (df.get(x) ?? 0) + 1);
  }
  const ordered = [...tickets].sort(
    (a, b) => (a.events[0]?.at ?? 0) - (b.events[0]?.at ?? 0) || a.id.localeCompare(b.id),
  );
  const byCat = new Map<CategoryId, Working[]>();
  for (const t of ordered) {
    const toks = tokens.get(t.id)!.filter((x) => (df.get(x) ?? 0) >= minDf);
    const list = byCat.get(t.category) ?? [];
    byCat.set(t.category, list);
    // Requests (new starters, leavers) all follow one workflow, so each request category is one group.
    if (CATEGORY_BY_ID[t.category].type === 'request') {
      const w: Working = list[0] ?? { category: t.category, members: [], freq: new Map(), signature: [] };
      if (!list[0]) list.push(w);
      w.members.push(t);
      for (const x of toks) w.freq.set(x, (w.freq.get(x) ?? 0) + 1);
      w.signature = signatureOf(w);
      continue;
    }
    if (toks.length === 0) continue;
    let best: Working | null = null;
    let bestScore = 0;
    for (const w of list) {
      const { score, shared } = overlapCoefficient(toks, w.signature);
      const needShared = Math.min(toks.length, w.signature.length) === 1 ? 1 : 2;
      if (shared < needShared || score < threshold) continue;
      if (score > bestScore || (score === bestScore && best && w.members.length > best.members.length)) {
        best = w;
        bestScore = score;
      }
    }
    if (!best) {
      best = { category: t.category, members: [], freq: new Map(), signature: [] };
      list.push(best);
    }
    best.members.push(t);
    for (const x of toks) best.freq.set(x, (best.freq.get(x) ?? 0) + 1);
    best.signature = signatureOf(best);
  }
  const out: RawCluster[] = [];
  for (const list of byCat.values())
    for (const w of list) out.push({ category: w.category, signature: w.signature, members: w.members });
  return out;
}

export type AutomationKind =
  'self-service' | 'script' | 'knowledge-article' | 'request-workflow' | 'problem-record';

export const AUTOMATION: Readonly<Record<AutomationKind, { label: string; deflection: number }>> = {
  'self-service': { label: 'Self-service with identity check', deflection: 0.7 },
  script: { label: 'Scripted fix pushed from the MDM', deflection: 0.8 },
  'knowledge-article': { label: 'Knowledge article', deflection: 0.4 },
  'request-workflow': { label: 'Request form and automated provisioning', deflection: 0.5 },
  'problem-record': { label: 'Problem record: fix the root cause', deflection: 0.3 },
};

export interface RecurringIssue {
  key: string;
  category: CategoryId;
  label: string;
  signature: string[];
  count: number;
  ticketIds: string[];
  avgWorkMinutes: number;
  totalWorkHours: number;
  topResolution: { code: ResolutionCode; share: number };
  topFix: { note: string; share: number };
  howToShare: number;
  kind: AutomationKind;
  /** Plain-language reason for the suggestion. */
  why: string;
  suggestion: string;
  /** Knowledge-article candidate: the same answer or fix keeps being given. */
  kbCandidate: boolean;
  /** Count scaled to a year from the window the tickets came from. */
  perYear: number;
  hoursSavedPerYear: number;
}

const SELF_SERVICE_TOKENS = ['password', 'lock', 'reset', 'code'];

function topOf<T>(xs: readonly T[]): { value: T; share: number } | null {
  if (xs.length === 0) return null;
  const m = new Map<T, number>();
  for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1);
  let best: T = xs[0]!;
  let n = 0;
  for (const [k, v] of m) if (v > n) [best, n] = [k, v];
  return { value: best, share: n / xs.length };
}

/** Longest average hands-on time for a fix a requester or first-line analyst could follow from an article. */
export const KB_MAX_MINUTES = 20;

/** Picks the automation type for a cluster. Rules run in order; the first match wins. */
export function suggest(
  category: CategoryId,
  signature: readonly string[],
  topFix: { note: string; share: number },
  topResolution: { code: ResolutionCode; share: number },
  howToShare: number,
): { kind: AutomationKind; why: string; suggestion: string } {
  if (CATEGORY_BY_ID[category].type === 'request') {
    return {
      kind: 'request-workflow',
      why: 'Planned request that follows the same steps every time.',
      suggestion:
        category === 'leaver'
          ? 'Trigger it from the HR termination date: disable accounts on schedule and book the device collection.'
          : 'Start it from the HR system with a form, and create the accounts and device order automatically.',
    };
  }
  if (topResolution.code === 'access-granted' && topResolution.share >= 0.6) {
    return {
      kind: 'request-workflow',
      why: `${Math.round(topResolution.share * 100)}% ended with access granted after an approval.`,
      suggestion:
        'Replace the ticket with a request form that routes to the manager and grants the role on approval.',
    };
  }
  const selfServ =
    category === 'mfa' ||
    (['ehr', 'email', 'vpn'].includes(category) && signature.some((t) => SELF_SERVICE_TOKENS.includes(t)));
  if (selfServ) {
    return {
      kind: 'self-service',
      why: 'Credential or MFA reset that the requester could do after an identity check.',
      suggestion: 'Offer a self-service reset with a verified identity check, linked from the login page.',
    };
  }
  if (topFix.share >= 0.6 && (topResolution.code === 'fixed' || topResolution.code === 'workaround')) {
    return {
      kind: 'script',
      why: `${Math.round(topFix.share * 100)}% were fixed the same way: "${topFix.note}".`,
      suggestion: `Turn that fix into a script, push it from the MDM, and run it automatically when monitoring sees the fault.`,
    };
  }
  if (howToShare >= 0.5) {
    return {
      kind: 'knowledge-article',
      why: `${Math.round(howToShare * 100)}% were answered with a how-to.`,
      suggestion: 'Publish a short knowledge article with screenshots and link it from the chat greeting.',
    };
  }
  return {
    kind: 'problem-record',
    why: 'Recurring fault without one standard fix.',
    suggestion: 'Open a problem record, find the root cause and fix it once.',
  };
}

/**
 * Recurring issues with "automate this" suggestions, ranked by estimated hours saved per year.
 * Hours saved = tickets per year x average hands-on minutes x expected deflection for the kind of
 * fix (self-service 70%, scripted fix 80%, knowledge article 40%, request workflow 50%, problem
 * record 30%) / 60.
 */
export function recurringIssues(
  tickets: readonly Ticket[],
  windowDays: number,
  opts: ClusterOptions & { minCount?: number } = {},
): RecurringIssue[] {
  const minCount = opts.minCount ?? 8;
  const scale = windowDays > 0 ? 365 / windowDays : 1;
  const out: RecurringIssue[] = [];
  for (const c of clusterTickets(tickets, opts)) {
    if (c.members.length < minCount) continue;
    const resolved = c.members.filter((t) => t.resolution !== null);
    const topRes = topOf(resolved.map((t) => t.resolution!.code));
    const topFix = topOf(resolved.map((t) => t.resolution!.note));
    const howTo = resolved.length
      ? resolved.filter((t) => t.resolution!.code === 'how-to').length / resolved.length
      : 0;
    const totalWork = c.members.reduce((s, t) => s + t.workMinutes, 0);
    const avgWork = totalWork / c.members.length;
    const fix = { note: topFix?.value ?? '', share: topFix?.share ?? 0 };
    const res = { code: topRes?.value ?? ('fixed' as ResolutionCode), share: topRes?.share ?? 0 };
    const s = suggest(c.category, c.signature, fix, res, howTo);
    const perYear = c.members.length * scale;
    const label =
      CATEGORY_BY_ID[c.category].type === 'request'
        ? `${CATEGORY_BY_ID[c.category].label} requests`
        : representativeTitle(c);
    out.push({
      key: `${c.category}:${c.signature.join('+')}`,
      category: c.category,
      label,
      signature: c.signature,
      count: c.members.length,
      ticketIds: c.members.map((t) => t.id),
      avgWorkMinutes: avgWork,
      totalWorkHours: totalWork / 60,
      topResolution: res,
      topFix: fix,
      howToShare: howTo,
      ...s,
      // A knowledge article helps when the answer is a how-to, or one standard fix short enough to follow from a page.
      kbCandidate:
        s.kind !== 'request-workflow' && (howTo >= 0.3 || (fix.share >= 0.6 && avgWork <= KB_MAX_MINUTES)),
      perYear,
      hoursSavedPerYear: (perYear * avgWork * AUTOMATION[s.kind].deflection) / 60,
    });
  }
  return out.sort((a, b) => b.hoursSavedPerYear - a.hoursSavedPerYear || a.key.localeCompare(b.key));
}

/** The member title closest to the signature, location names removed; ties go to the most common title. */
function representativeTitle(c: RawCluster): string {
  const counts = new Map<string, number>();
  for (const t of c.members) {
    const clean = stripLocation(t.title);
    counts.set(clean, (counts.get(clean) ?? 0) + 1);
  }
  let best = '';
  let bestKey: [number, number] = [-1, -1];
  for (const [title, n] of counts) {
    const { score } = overlapCoefficient(tokenize(title), c.signature);
    const k: [number, number] = [score, n];
    if (k[0] > bestKey[0] || (k[0] === bestKey[0] && k[1] > bestKey[1])) {
      best = title;
      bestKey = k;
    }
  }
  return best;
}

export function stripLocation(title: string): string {
  let s = title;
  for (const l of LOCATIONS) s = s.replace(new RegExp(`\\s*(?:at|in|for|,|-)?\\s*\\b${l}\\b`, 'g'), '');
  return s
    .replace(/\s{2,}/g, ' ')
    .replace(/[\s,:-]+$/, '')
    .trim();
}
