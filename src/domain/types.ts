export type CategoryId =
  | 'ehr'
  | 'print'
  | 'vpn'
  | 'mfa'
  | 'phone'
  | 'starter'
  | 'leaver'
  | 'hardware'
  | 'wifi'
  | 'email';

export type TicketType = 'incident' | 'request';

export interface Category {
  id: CategoryId;
  label: string;
  /** Requests (new starters, leavers) are planned work and are left out of first contact resolution. */
  type: TicketType;
}

export const CATEGORIES: readonly Category[] = [
  { id: 'ehr', label: 'EHR access', type: 'incident' },
  { id: 'print', label: 'Printer and scanner', type: 'incident' },
  { id: 'vpn', label: 'VPN', type: 'incident' },
  { id: 'mfa', label: 'MFA reset', type: 'incident' },
  { id: 'phone', label: 'Softphone', type: 'incident' },
  { id: 'starter', label: 'New starter', type: 'request' },
  { id: 'leaver', label: 'Leaver', type: 'request' },
  { id: 'hardware', label: 'Hardware', type: 'incident' },
  { id: 'wifi', label: 'Wi-Fi', type: 'incident' },
  { id: 'email', label: 'Email', type: 'incident' },
];

export const CATEGORY_BY_ID: Readonly<Record<CategoryId, Category>> = Object.fromEntries(
  CATEGORIES.map((c) => [c.id, c]),
) as Record<CategoryId, Category>;

export type Channel = 'chat' | 'email' | 'remote' | 'walkup';

export const CHANNELS: readonly { id: Channel; label: string }[] = [
  { id: 'chat', label: 'Chat' },
  { id: 'email', label: 'Email' },
  { id: 'remote', label: 'Remote session' },
  { id: 'walkup', label: 'Walk-up' },
];

export type Priority = 'P1' | 'P2' | 'P3' | 'P4';
export const PRIORITIES: readonly Priority[] = ['P1', 'P2', 'P3', 'P4'];
export const PRIORITY_LABEL: Readonly<Record<Priority, string>> = {
  P1: 'Critical',
  P2: 'High',
  P3: 'Normal',
  P4: 'Low',
};

export const DEPARTMENTS = [
  'Clinical',
  'Front Desk',
  'Billing and Revenue Cycle',
  'Care Coordination',
  'HR',
  'Finance',
  'IT',
  'Leadership',
] as const;
export type Department = (typeof DEPARTMENTS)[number];

/** Staff per department (162 in all). Used for tickets per head. */
export const HEADCOUNT: Readonly<Record<Department, number>> = {
  Clinical: 78,
  'Front Desk': 27,
  'Billing and Revenue Cycle': 22,
  'Care Coordination': 12,
  HR: 5,
  Finance: 6,
  IT: 3,
  Leadership: 9,
};

export const LOCATIONS = [
  'Asheville',
  'Charlotte',
  'Durham',
  'Greenville',
  'Knoxville',
  'Roanoke',
  'Chattanooga',
  'Spartanburg',
  'Boone',
  'Remote',
] as const;
export type Location = (typeof LOCATIONS)[number];

export interface Agent {
  id: string;
  name: string;
  role: string;
}

export const AGENTS: readonly Agent[] = [
  { id: 'ib', name: 'Imani Brooks', role: 'Service Desk Analyst' },
  { id: 'mb', name: 'Marcus Bell', role: 'Systems and Endpoint Engineer' },
  { id: 'ra', name: 'Renata Alvarez', role: 'IT Director' },
];

export type EventType = 'created' | 'responded' | 'note' | 'waiting' | 'resumed' | 'resolved' | 'reopened';

export interface TicketEvent {
  at: number;
  type: EventType;
  /** Agent id, or 'requester' or 'system'. */
  by: string;
}

export type ResolutionCode =
  | 'fixed'
  | 'workaround'
  | 'how-to'
  | 'access-granted'
  | 'replaced'
  | 'fulfilled'
  | 'no-fault';

export const RESOLUTION_LABEL: Readonly<Record<ResolutionCode, string>> = {
  fixed: 'Fixed',
  workaround: 'Workaround',
  'how-to': 'How-to answered',
  'access-granted': 'Access granted',
  replaced: 'Replaced',
  fulfilled: 'Request fulfilled',
  'no-fault': 'No fault found',
};

export interface Ticket {
  id: string;
  title: string;
  category: CategoryId;
  channel: Channel;
  priority: Priority;
  requester: string;
  department: Department;
  location: Location;
  assignee: string;
  /** Chronological event log. The first event is always 'created'. */
  events: TicketEvent[];
  /** Interactions with the requester before resolution. */
  contacts: number;
  /** Handed to a vendor or another team. */
  escalated: boolean;
  resolution: { code: ResolutionCode; note: string } | null;
  /** Hands-on agent time, in minutes. */
  workMinutes: number;
}

/** A day's non-ticket work for one person: endpoint items and other bullets for the EOD. */
export interface WorkLog {
  /** `${agentId}:${YYYY-MM-DD}` */
  key: string;
  agent: string;
  day: string;
  endpointItems: number;
  items: string[];
}

export type AnnotationKind = 'change' | 'incident' | 'people';

export interface Annotation {
  id: string;
  day: string;
  label: string;
  kind: AnnotationKind;
}
