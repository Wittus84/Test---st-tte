import { beforeEach, describe, expect, it } from 'vitest';
import { createDemoServer, type DemoServer } from '../../src/demo/server.ts';
import { DEMO_DEFAULT_PASSWORD } from '../../server/seed.ts';
import { localDate } from '../../server/time.ts';

// Runs with `vitest --mode demo`: express and node:crypto are swapped for the browser shims, as in the demo build.

let s: DemoServer;
const send = (method: string, path: string, body?: unknown) => s.fetch(path, { method, body });
const login = (email: string, password = DEMO_DEFAULT_PASSWORD) => send('POST', '/auth/login', { email, password });

beforeEach(async () => {
  s = await createDemoServer();
});

describe('browser demo', () => {
  it('starts without Node globals such as Buffer, like in a browser', async () => {
    const g = globalThis as { Buffer?: unknown };
    const saved = g.Buffer;
    delete g.Buffer;
    try {
      const server = await createDemoServer();
      expect((await server.fetch('/config')).status).toBe(200);
    } finally {
      g.Buffer = saved;
    }
  });

  it('says it is a demo and hides the test logins', async () => {
    expect((await send('GET', '/config')).body).toEqual({ demoMode: true, showDemoLogins: false });
  });

  it('rejects a wrong password and keeps data behind login', async () => {
    expect((await login('leder@eksempel.dk', 'forkert-123')).status).toBe(401);
    expect((await send('GET', '/residents')).status).toBe(401);
    expect((await send('GET', '/auth/me')).body).toEqual({ user: null });
  });

  it('signs in and out', async () => {
    const res = await login('LEDER@eksempel.dk');
    expect(res.status).toBe(200);
    expect((await send('GET', '/auth/me')).body.user.role).toBe('leader');
    await send('POST', '/auth/logout');
    expect((await send('GET', '/residents')).status).toBe(401);
  });

  it('runs the real server rules, such as leader-only actions', async () => {
    await login('mikkel@eksempel.dk');
    const res = await send('POST', '/residents', { name: 'Ny Borger', birthDate: '1990-01-01' });
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('forbidden');
  });

  it('lets only the author edit a note', async () => {
    await login('leder@eksempel.dk');
    const [resident] = (await send('GET', '/residents')).body;
    const note = await send('POST', `/residents/${resident.id}/notes`, { category: 'daily', body: 'Notat fra lederen' });
    expect(note.status).toBe(201);
    await send('POST', '/auth/logout');
    await login('mikkel@eksempel.dk');
    expect((await send('PATCH', `/notes/${note.body.id}`, { body: 'Ændret' })).status).toBe(403);
  });

  it('answers validation errors like the server', async () => {
    await login('leder@eksempel.dk');
    const [resident] = (await send('GET', '/residents')).body;
    const res = await send('POST', `/residents/${resident.id}/notes`, { category: 'daily', body: '   ' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('invalid_input');
    expect((await send('GET', '/residents/ikke-et-id')).status).toBe(400);
  });

  it('shows the dashboard for today', async () => {
    await login('mikkel@eksempel.dk');
    const res = await send('GET', '/dashboard');
    expect(res.status).toBe(200);
    expect(res.body.today).toBe(localDate());
  });

  it('lets a leader add a colleague, who can then sign in with the demo password', async () => {
    await login('leder@eksempel.dk');
    const res = await send('POST', '/staff', { email: 'ny@eksempel.dk', name: 'Ny Kollega', role: 'staff', password: 'EnGodKode2026' });
    expect(res.status).toBe(201);
    await send('POST', '/auth/logout');
    expect((await login('ny@eksempel.dk')).status).toBe(200);
  });

  it('does not change passwords in the demo', async () => {
    await login('leder@eksempel.dk');
    const res = await send('POST', '/auth/password', { current: DEMO_DEFAULT_PASSWORD, next: 'EnNyKode2026' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('not_in_demo');
  });

  it('answers unknown paths with 404', async () => {
    await login('leder@eksempel.dk');
    expect((await send('GET', '/findes-ikke')).status).toBe(404);
  });
});
