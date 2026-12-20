import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { openDb, type Db } from '../server/db.ts';
import { openMemoryDb } from '../server/db-memory.ts';
import { createApp } from '../server/app.ts';
import { DEMO_DEFAULT_PASSWORD, seedDemo } from '../server/seed.ts';
import { localDate } from '../server/time.ts';
import { LoginLimiter } from '../server/auth.ts';
import { parseTrustProxy, startupConfig } from '../server/config.ts';

let db: Db;
let app: Express;
const H = { 'x-stoettespor': '1' };

async function login(email: string, password = DEMO_DEFAULT_PASSWORD) {
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/login').set(H).send({ email, password });
  expect(res.status).toBe(200);
  return agent;
}

beforeAll(async () => {
  // TEST_DB=memory runs the same tests on pg-mem, the database the browser demo uses.
  db = process.env.TEST_DB === 'memory' ? await openMemoryDb() : await openDb(); // in-memory PGlite
  await seedDemo(db);
  app = createApp(db, { secureCookies: false });
});
afterAll(() => db.close());

describe('login and sessions', () => {
  it('rejects a wrong password', async () => {
    const res = await request(app).post('/api/auth/login').set(H).send({ email: 'sara@eksempel.dk', password: 'forkert-123' });
    expect(res.status).toBe(401);
  });

  it('sets an httpOnly, SameSite=Strict session cookie', async () => {
    const res = await request(app).post('/api/auth/login').set(H).send({ email: 'leder@eksempel.dk', password: DEMO_DEFAULT_PASSWORD });
    const cookie = String(res.headers['set-cookie']);
    expect(cookie).toMatch(/ss_session=/);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Strict/);
  });

  it('blocks data for visitors who are not signed in', async () => {
    expect((await request(app).get('/api/residents')).status).toBe(401);
  });

  it('refuses changes without the CSRF header', async () => {
    const agent = await login('leder@eksempel.dk');
    const res = await agent.post('/api/residents').send({ name: 'X', birthDate: '1990-01-01' });
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('csrf');
  });

  it('locks an email after five failed logins', async () => {
    for (let i = 0; i < 5; i++) {
      await request(app).post('/api/auth/login').set(H).send({ email: 'jonas@eksempel.dk', password: 'forkert-123' });
    }
    const res = await request(app).post('/api/auth/login').set(H).send({ email: 'jonas@eksempel.dk', password: DEMO_DEFAULT_PASSWORD });
    expect(res.status).toBe(429);
  });

  it('ends the sessions of a deactivated user', async () => {
    const leader = await login('leder@eksempel.dk');
    const created = await leader.post('/api/staff').set(H)
      .send({ email: 'vikar@eksempel.dk', name: 'Vikar Test', role: 'staff', password: 'Vikar12345' });
    expect(created.status).toBe(201);
    const vikar = await login('vikar@eksempel.dk', 'Vikar12345');
    expect((await vikar.get('/api/residents')).status).toBe(200);
    await leader.patch(`/api/staff/${created.body.id}`).set(H).send({ active: false });
    expect((await vikar.get('/api/residents')).status).toBe(401);
  });

  it('rejects weak passwords for new staff', async () => {
    const leader = await login('leder@eksempel.dk');
    const res = await leader.post('/api/staff').set(H).send({ email: 'svag@eksempel.dk', name: 'Svag', role: 'staff', password: 'kort1' });
    expect(res.body.error).toBe('password_too_short');
  });
});

describe('roles', () => {
  it('lets only leaders create residents', async () => {
    const staff = await login('mikkel@eksempel.dk');
    const body = { name: 'Ny Borger', birthDate: '1990-01-01' };
    expect((await staff.post('/api/residents').set(H).send(body)).status).toBe(403);
    const leader = await login('leder@eksempel.dk');
    expect((await leader.post('/api/residents').set(H).send(body)).status).toBe(201);
  });

  it('lets only leaders change a medication list', async () => {
    const staff = await login('mikkel@eksempel.dk');
    const [resident] = (await staff.get('/api/residents')).body;
    const med = { residentId: resident.id, name: 'Test', dose: '1 tablet', kind: 'regular', times: ['08:00'], startDate: localDate() };
    expect((await staff.post('/api/medications').set(H).send(med)).status).toBe(403);
  });
});

describe('journal', () => {
  it('logs who opened a record, visible to leaders only', async () => {
    const staff = await login('sara@eksempel.dk');
    const [resident] = (await staff.get('/api/residents')).body;
    await staff.get(`/api/residents/${resident.id}`);
    const leader = await login('leder@eksempel.dk');
    const leaderView = (await leader.get(`/api/residents/${resident.id}/activity`)).body;
    expect(leaderView.some((a: { action: string; userName: string }) => a.action === 'view' && a.userName === 'Sara Lind')).toBe(true);
    const staffView = (await staff.get(`/api/residents/${resident.id}/activity`)).body;
    expect(staffView.some((a: { action: string }) => a.action === 'view')).toBe(false);
  });

  it('lets only the author edit a note, keeping the old text in the log', async () => {
    const sara = await login('sara@eksempel.dk');
    const [resident] = (await sara.get('/api/residents')).body;
    const note = await sara.post(`/api/residents/${resident.id}/notes`).set(H).send({ category: 'daily', body: 'Første udgave' });
    expect(note.status).toBe(201);
    const mikkel = await login('mikkel@eksempel.dk');
    expect((await mikkel.patch(`/api/notes/${note.body.id}`).set(H).send({ body: 'Ændret' })).status).toBe(403);
    expect((await sara.patch(`/api/notes/${note.body.id}`).set(H).send({ body: 'Rettet udgave' })).status).toBe(200);
    const [log] = await db.query<{ details: { previous: { body: string } } }>(
      `select details from audit_log where entity = 'note' and entity_id = $1 and action = 'update'`, [note.body.id]);
    expect(log.details.previous.body).toBe('Første udgave');
  });

  it('rejects an empty note', async () => {
    const sara = await login('sara@eksempel.dk');
    const [resident] = (await sara.get('/api/residents')).body;
    const res = await sara.post(`/api/residents/${resident.id}/notes`).set(H).send({ category: 'daily', body: '   ' });
    expect(res.status).toBe(400);
  });
});

describe('goals', () => {
  it('lists goals whose follow-up date has passed as overdue', async () => {
    const staff = await login('mikkel@eksempel.dk');
    const overdue = (await staff.get('/api/goals?status=overdue')).body;
    expect(overdue.length).toBeGreaterThan(0);
    for (const g of overdue) expect(g.followUpDate < localDate()).toBe(true);
  });

  it('refuses a subgoal without a parent goal', async () => {
    const staff = await login('mikkel@eksempel.dk');
    const [resident] = (await staff.get('/api/residents')).body;
    const res = await staff.post('/api/goals').set(H).send({
      residentId: resident.id, kind: 'subgoal', title: 'Uden forælder', startDate: localDate(), followUpDate: localDate(),
    });
    expect(res.body.error).toBe('parent_required');
  });
});

describe('medication', () => {
  async function regularMed() {
    const leader = await login('leder@eksempel.dk');
    const [resident] = (await leader.get('/api/residents')).body;
    const med = await leader.post('/api/medications').set(H).send({
      residentId: resident.id, name: 'Testmedicin', dose: '1 tablet', kind: 'regular', times: ['08:00'], startDate: localDate(),
    });
    return { leader, medId: med.body.id as string };
  }

  it('registers a dose once per scheduled time', async () => {
    const { leader, medId } = await regularMed();
    const dose = { medicationId: medId, date: localDate(), time: '08:00', status: 'given' };
    expect((await leader.post('/api/administrations').set(H).send(dose)).status).toBe(201);
    expect((await leader.post('/api/administrations').set(H).send(dose)).status).toBe(409);
  });

  it('refuses a time that is not on the prescription', async () => {
    const { leader, medId } = await regularMed();
    const res = await leader.post('/api/administrations').set(H).send({ medicationId: medId, date: localDate(), time: '09:00', status: 'given' });
    expect(res.body.error).toBe('invalid_time');
  });

  it('requires a reason when a dose was not given', async () => {
    const { leader, medId } = await regularMed();
    const res = await leader.post('/api/administrations').set(H).send({ medicationId: medId, date: localDate(), time: '08:00', status: 'not_given' });
    expect(res.body.error).toBe('reason_required');
  });

  it('shows every regular dose time in the day schedule', async () => {
    const staff = await login('mikkel@eksempel.dk');
    const schedule = (await staff.get('/api/medication-schedule')).body;
    expect(schedule.some((s: { name: string; time: string }) => s.name === 'Cetirizin' && s.time === '20:00')).toBe(true);
  });
});

describe('dashboard', () => {
  it('returns today, counts and my appointments', async () => {
    const staff = await login('mikkel@eksempel.dk');
    const res = await staff.get('/api/dashboard');
    expect(res.status).toBe(200);
    expect(res.body.today).toBe(localDate());
    expect(res.body.counts.residents).toBeGreaterThanOrEqual(8);
    expect(Array.isArray(res.body.myAppointments)).toBe(true);
    expect(res.body.overdueGoals.length).toBeGreaterThan(0);
  });
});

describe('login limits', () => {
  it('does not lock other users out when one email fails from the same IP', async () => {
    for (let i = 0; i < 6; i++) {
      await request(app).post('/api/auth/login').set(H).send({ email: 'ukendt@eksempel.dk', password: 'forkert-123' });
    }
    await login('sara@eksempel.dk');
  });
});

describe('session check', () => {
  it('answers /auth/me with no user when signed out', async () => {
    const res = await request(app).get('/api/auth/me');
    expect(res.status).toBe(200);
    expect(res.body.user).toBeNull();
  });
});

describe('security review fixes', () => {
  it('ignores field names that come from Object.prototype when updating a resident', async () => {
    const agent = await login('leder@eksempel.dk');
    const [resident] = (await agent.get('/api/residents')).body;
    const res = await agent.patch(`/api/residents/${resident.id}`).set(H)
      .send(JSON.parse('{"toString":"x","__proto__":"y","constructor":"z","address":"Testvej 1, 8000 Aarhus C"}'));
    expect(res.status).toBe(200);
    expect((await agent.get(`/api/residents/${resident.id}`)).body.address).toBe('Testvej 1, 8000 Aarhus C');
  });

  it('reads TRUST_PROXY as a hop count and trusts no proxy by default', () => {
    expect(parseTrustProxy(undefined)).toBe(false);
    expect(parseTrustProxy('')).toBe(false);
    expect(parseTrustProxy('0')).toBe(false);
    expect(parseTrustProxy('2')).toBe(2);
    expect(() => parseTrustProxy('true')).toThrow();
  });

  it('does not let a forged X-Forwarded-For dodge the IP login limit', async () => {
    const fresh = createApp(db, { secureCookies: false });
    for (let i = 0; i < 30; i++) {
      await request(fresh).post('/api/auth/login').set(H).set('X-Forwarded-For', `10.0.0.${i}`)
        .send({ email: `ukendt${i}@eksempel.dk`, password: 'forkert-123' });
    }
    const res = await request(fresh).post('/api/auth/login').set(H).set('X-Forwarded-For', '10.0.1.1')
      .send({ email: 'ukendt-ny@eksempel.dk', password: 'forkert-123' });
    expect(res.status).toBe(429);
  });

  it('forgets expired login failures, so many emails cannot fill memory', async () => {
    const limiter = new LoginLimiter({ e: 5 }, 10);
    for (let i = 0; i < 1500; i++) limiter.fail(`e:${i}@x.dk`);
    await new Promise((r) => setTimeout(r, 25));
    limiter.fail('e:last@x.dk');
    expect(limiter.size).toBeLessThanOrEqual(1);
  });
});

describe('hosted demo that resets on restart', () => {
  const env = (e: Record<string, string>) => e as NodeJS.ProcessEnv;

  it('refuses production without a database unless DEMO_RESET is on', () => {
    expect(() => startupConfig(env({ NODE_ENV: 'production' }))).toThrow(/DATABASE_URL/);
  });

  it('needs a strong DEMO_PASSWORD for a reset demo', () => {
    expect(() => startupConfig(env({ NODE_ENV: 'production', DEMO_RESET: 'true' }))).toThrow(/DEMO_PASSWORD/);
    expect(() => startupConfig(env({ NODE_ENV: 'production', DEMO_RESET: 'true', DEMO_PASSWORD: 'kort1' }))).toThrow(/DEMO_PASSWORD/);
  });

  it('never runs a reset demo against a real database', () => {
    expect(() => startupConfig(env({ NODE_ENV: 'production', DEMO_RESET: 'true', DEMO_PASSWORD: 'EnLangDemoKode2026', DATABASE_URL: 'postgres://x' }))).toThrow(/DATABASE_URL/);
  });

  it('runs a reset demo in memory with fresh data and hidden logins', () => {
    const c = startupConfig(env({ NODE_ENV: 'production', DEMO_RESET: 'true', DEMO_PASSWORD: 'EnLangDemoKode2026' }));
    expect(c).toMatchObject({ dataDir: undefined, url: undefined, seed: 'always', demoPassword: 'EnLangDemoKode2026', demoMode: true, showDemoLogins: false, secureCookies: true });
  });

  it('shows the test logins only in local development', () => {
    expect(startupConfig(env({}))).toMatchObject({ dataDir: '.data/pglite', seed: 'if-empty', demoMode: true, showDemoLogins: true, secureCookies: false });
  });

  it('tells the front-end whether to show the test logins', async () => {
    const hidden = createApp(db, { secureCookies: false, demoMode: true });
    expect((await request(hidden).get('/api/config')).body).toEqual({ demoMode: true, showDemoLogins: false });
    const shown = createApp(db, { secureCookies: false, demoMode: true, showDemoLogins: true });
    expect((await request(shown).get('/api/config')).body.showDemoLogins).toBe(true);
  });
});
