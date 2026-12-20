/** Thin fetch wrapper: JSON in and out, CSRF header on every call, errors as ApiError. */
export class ApiError extends Error {
  constructor(public status: number, public code: string) {
    super(code);
  }
}

/** True in the browser-only demo build (`vite build --mode demo`), where no server exists. */
export const IS_DEMO = import.meta.env.MODE === 'demo';

let demoServer: Promise<import('./demo/server.ts').DemoServer> | undefined;

async function send(path: string, init: { method?: string; body?: unknown }): Promise<{ ok: boolean; status: number; data: unknown }> {
  if (IS_DEMO) {
    demoServer ??= import('./demo/server.ts').then((m) => m.createDemoServer());
    const res = await (await demoServer).fetch(path, init);
    return { ok: res.status < 400, status: res.status, data: res.body };
  }
  const res = await fetch(`/api${path}`, {
    method: init.method ?? 'GET',
    headers: { 'x-stoettespor': '1', ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}) },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    credentials: 'same-origin',
  });
  return { ok: res.ok, status: res.status, data: await res.json().catch(() => ({})) };
}

export async function api<T = unknown>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const { ok, status, data } = await send(path, init);
  const res = { ok, status };
  if (!res.ok) {
    if (res.status === 401 && path !== '/auth/login' && path !== '/auth/me') window.dispatchEvent(new Event('ss:signed-out'));
    throw new ApiError(res.status, (data as { error?: string }).error ?? 'server_error');
  }
  return data as T;
}

export const post = <T = unknown>(path: string, body: unknown) => api<T>(path, { method: 'POST', body });
export const patch = <T = unknown>(path: string, body: unknown) => api<T>(path, { method: 'PATCH', body });
export const del = <T = unknown>(path: string) => api<T>(path, { method: 'DELETE' });

// ---- Shapes returned by the API ----

export type Role = 'leader' | 'staff';
export interface User { id: string; email: string; name: string; title: string; role: Role; active?: boolean }
export interface Resident {
  id: string; name: string; birthDate: string; address: string; contacts: string; primaryStaffId: string | null;
  primaryStaffName: string | null; provision: string; supportType: 'home' | 'residence'; active: boolean;
}
export type NoteCategory = 'daily' | 'wellbeing' | 'health' | 'contact' | 'other';
export interface Note {
  id: string; residentId: string; residentName?: string; authorId: string; authorName: string; category: NoteCategory;
  body: string; occurredAt: string; createdAt: string; updatedAt: string;
}
export interface Observation { id: string; kind: string; body: string; occurredAt: string; authorName: string }
export type GoalStatus = 'not_started' | 'in_progress' | 'achieved' | 'not_achieved';
export interface Goal {
  id: string; residentId: string; residentName: string; parentId: string | null; kind: 'goal' | 'subgoal' | 'intervention';
  title: string; description: string; responsibleId: string | null; responsibleName: string | null; startDate: string;
  followUpDate: string; status: GoalStatus; overdue: boolean; noteCount: number;
}
export interface GoalNote { id: string; body: string; createdAt: string; authorName: string }
export interface Appointment {
  id: string; residentId: string; residentName: string; residentAddress: string; staffId: string; staffName: string;
  startsAt: string; endsAt: string; type: 'visit' | 'meeting' | 'phone' | 'other'; note: string;
}
export interface Medication {
  id: string; residentId: string; name: string; strength: string; dose: string; times: string[]; kind: 'regular' | 'prn';
  startDate: string; endDate: string | null; prescribedBy: string; instructions: string; current: boolean;
}
export interface ScheduleSlot {
  medicationId: string; residentId: string; residentName: string; name: string; strength: string; dose: string;
  kind: 'regular' | 'prn'; instructions: string; time: string | null; due: boolean;
  administrations: { id: string; status: 'given' | 'not_given'; reason: string; givenAt: string; givenByName: string }[];
}
export interface Activity { id: string; at: string; action: string; entity: string; userName: string | null }
export interface Dashboard {
  today: string;
  counts: { residents: number; appointmentsToday: number; overdueGoals: number; missingMedication: number };
  myAppointments: Omit<Appointment, 'staffId' | 'staffName'>[];
  overdueGoals: { id: string; residentId: string; residentName: string; title: string; followUpDate: string; responsibleName: string | null }[];
  missingMedication: ScheduleSlot[];
  recentNotes: Note[];
}
