import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { openDb } from '../server/db.ts';
import { openMemoryDb } from '../server/db-memory.ts';
import { createApp } from '../server/app.ts';
import { DEMO_DEFAULT_PASSWORD, seedDemo } from '../server/seed.ts';
import { localDate } from '../server/time.ts';

// The browser demo runs the real server code on pg-mem instead of PostgreSQL. This contract test calls
// every read endpoint the front-end uses on both and requires the same answers, ids and clock times aside.

const H = { 'x-stoettespor': '1' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:?\d{2})$/;

/** Replaces ids and instants with placeholders, keeping plain dates (YYYY-MM-DD) as they are. */
function normalize(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(normalize);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, normalize(x)]));
  if (typeof v === 'string' && UUID.test(v)) return '<id>';
  if (typeof v === 'string' && INSTANT.test(v)) return '<instant>';
  return v;
}

async function setup(open: () => Promise<Awaited<ReturnType<typeof openDb>>>) {
  const db = await open();
  await seedDemo(db);
  const app: Express = createApp(db, { secureCookies: false });
  const agent = request.agent(app);
  expect((await agent.post('/api/auth/login').set(H).send({ email: 'leder@eksempel.dk', password: DEMO_DEFAULT_PASSWORD })).status).toBe(200);
  return agent;
}

let real: request.Agent;
let memory: request.Agent;
beforeAll(async () => {
  real = await setup(() => openDb());
  memory = await setup(openMemoryDb);
});

async function both(path: (agent: request.Agent) => Promise<string>) {
  const [a, b] = [await path(real), await path(memory)];
  const [ra, rb] = [await real.get(`/api${a}`), await memory.get(`/api${b}`)];
  expect(rb.status).toBe(ra.status);
  expect(normalize(rb.body)).toEqual(normalize(ra.body));
  return rb.body;
}

const firstResident = async (agent: request.Agent) => (await agent.get('/api/residents')).body[0].id as string;
const firstGoal = async (agent: request.Agent) => (await agent.get('/api/goals')).body[0].id as string;

describe('the browser demo database answers like PostgreSQL', () => {
  const today = localDate();
  const from = new Date(Date.now() - 7 * 86400_000).toISOString();
  const to = new Date(Date.now() + 7 * 86400_000).toISOString();

  it('returns dates as YYYY-MM-DD, like PostgreSQL', async () => {
    const residents = await both(async () => '/residents');
    expect(residents[0].birthDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
  it('/residents?all=1', () => both(async () => '/residents?all=1'));
  it('/residents?q=', () => both(async () => '/residents?q=Aarhus'));
  it('/residents/:id', () => both(async (a) => `/residents/${await firstResident(a)}`));
  it('/residents/:id/notes', () => both(async (a) => `/residents/${await firstResident(a)}/notes`));
  it('/residents/:id/notes?category=', () => both(async (a) => `/residents/${await firstResident(a)}/notes?category=daily`));
  it('/residents/:id/observations', () => both(async (a) => `/residents/${await firstResident(a)}/observations`));
  it('/residents/:id/medications', () => both(async (a) => `/residents/${await firstResident(a)}/medications`));
  it('/goals', () => both(async () => '/goals'));
  it('/goals?status=overdue', () => both(async () => '/goals?status=overdue'));
  it('/goals/:id/notes', () => both(async (a) => `/goals/${await firstGoal(a)}/notes`));
  it('/appointments', () => both(async () => `/appointments?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`));
  it('/medication-schedule', () => both(async () => `/medication-schedule?date=${today}`));
  it('/dashboard', () => both(async () => '/dashboard'));
  it('/staff', () => both(async () => '/staff'));
});
