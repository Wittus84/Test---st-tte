/**
 * The browser demo's "server": the real route files from server/routes run in the page on pg-mem, an
 * in-memory PostgreSQL emulator. Only login differs: the demo has no password hashing, so it accepts the
 * demo password for every active user. Nothing leaves the browser, and a reload starts over with fresh
 * fictional data.
 */
import { z } from 'zod';
import { openMemoryDb } from '../../server/db-memory.ts';
import { DEMO_DEFAULT_PASSWORD, seedDemo } from '../../server/seed.ts';
import { requireUser, type SessionUser } from '../../server/auth.ts';
import { HttpError, audit, parse } from '../../server/http.ts';
import { errorResponse } from '../../server/errors.ts';
import { residentRoutes } from '../../server/routes/residents.ts';
import { planRoutes } from '../../server/routes/plans.ts';
import { medicationRoutes } from '../../server/routes/medication.ts';
import { dashboardRoutes } from '../../server/routes/dashboard.ts';
import { staffRoutes } from '../../server/routes/staff.ts';
import type { Db } from '../../server/db.ts';
import { installBufferStub } from './buffer-stub.ts';
import { Router, ShimResponse, type ShimRequest, type ShimRouter } from './express-shim.ts';

export interface DemoServer {
  fetch(path: string, init?: { method?: string; body?: unknown }): Promise<{ status: number; body: any }>;
}

// No real hash exists in the demo; the value only fills the column.
const NO_HASH = 'demo';

function demoAuthRoutes(db: Db, session: { userId: string | null }) {
  const r = Router();
  r.post('/auth/login', async (req, res) => {
    const body = parse(z.object({ email: z.string().trim().toLowerCase().max(200), password: z.string().max(200) }), req.body);
    const user = (await db.query<SessionUser & { active: boolean }>(
      'select id, email, name, title, role, active from users where lower(email) = $1', [body.email],
    ))[0];
    if (!user || !user.active || body.password !== DEMO_DEFAULT_PASSWORD) {
      await audit(db, req as never, 'login_failed', 'user', user?.id ?? null, null, { email: body.email });
      throw new HttpError(401, 'invalid_credentials');
    }
    session.userId = user.id;
    req.user = user;
    await audit(db, req as never, 'login', 'user', user.id, null);
    res.json({ user: { id: user.id, email: user.email, name: user.name, title: user.title, role: user.role } });
  });
  r.post('/auth/logout', async (req, res) => {
    if (req.user) await audit(db, req as never, 'logout', 'user', (req.user as SessionUser).id, null);
    session.userId = null;
    res.json({ ok: true });
  });
  r.get('/auth/me', (req, res) => {
    res.json({ user: req.user ?? null });
  });
  r.post('/auth/password', requireUser as never, () => {
    throw new HttpError(400, 'not_in_demo');
  });
  return r;
}

export async function createDemoServer(): Promise<DemoServer> {
  installBufferStub();
  const db = await openMemoryDb();
  await seedDemo(db, { passwordHash: NO_HASH });
  const session: { userId: string | null } = { userId: null };

  // Same order as server/app.ts: open endpoints, login, then everything behind requireUser.
  const api = Router();
  api.get('/health', (_req, res) => res.json({ ok: true }));
  api.get('/config', (_req, res) => res.json({ demoMode: true, showDemoLogins: false }));
  api.use(demoAuthRoutes(db, session));
  api.use(requireUser as never);
  const routes = [
    staffRoutes(db, { hashPassword: async () => NO_HASH }),
    residentRoutes(db),
    planRoutes(db),
    medicationRoutes(db),
    dashboardRoutes(db),
  ] as unknown as ShimRouter[];
  for (const r of routes) api.use(r);

  async function currentUser(): Promise<SessionUser | undefined> {
    if (!session.userId) return undefined;
    const row = (await db.query<SessionUser>(
      'select id, email, name, title, role from users where id = $1 and active', [session.userId],
    ))[0];
    if (!row) session.userId = null;
    return row;
  }

  return {
    async fetch(path, init = {}) {
      const url = new URL(path, 'http://demo.local');
      // Like Express, a body arrives as parsed JSON, and the query as plain strings.
      const body = init.body === undefined ? undefined : JSON.parse(JSON.stringify(init.body));
      const req: ShimRequest = {
        method: (init.method ?? 'GET').toUpperCase(),
        path: url.pathname,
        query: Object.fromEntries(url.searchParams),
        body,
        params: {},
        ip: 'demo',
        cookies: {},
        get: () => undefined,
      };
      const res = new ShimResponse();
      try {
        req.user = await currentUser();
        if (!(await api.handle(req, res))) res.status(404).json({ error: 'not_found' });
      } catch (err) {
        const out = errorResponse(err);
        res.status(out.status).json(out.body);
      }
      // A JSON round trip gives the front-end exactly what it would get over HTTP (dates as strings).
      return { status: res.statusCode, body: res.body === undefined ? {} : JSON.parse(JSON.stringify(res.body)) };
    },
  };
}
