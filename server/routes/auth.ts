import { Router } from 'express';
import { z } from 'zod';
import type { Db } from '../db.ts';
import {
  LoginLimiter, SESSION_COOKIE, createSession, destroySession, hashPassword, passwordProblem,
  requireUser, sessionCookieOptions, verifyPassword,
} from '../auth.ts';
import { HttpError, audit, one, parse } from '../http.ts';

// Same work for unknown emails as for real ones, so response time does not reveal which exist.
const DUMMY_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA==$' + Buffer.alloc(64).toString('base64');

export function authRoutes(db: Db, opts: { secureCookies: boolean }) {
  const r = Router();
  const limiter = new LoginLimiter();

  r.post('/auth/login', async (req, res) => {
    const body = parse(z.object({ email: z.string().trim().toLowerCase().max(200), password: z.string().max(200) }), req.body);
    const keys = [`e:${body.email}`, `ip:${req.ip}`];
    if (limiter.blocked(...keys)) throw new HttpError(429, 'too_many_attempts');
    const user = (await db.query<{ id: string; password_hash: string; active: boolean }>(
      'select id, password_hash, active from users where lower(email) = $1', [body.email],
    ))[0];
    const ok = await verifyPassword(body.password, user?.password_hash ?? DUMMY_HASH);
    if (!user || !ok || !user.active) {
      limiter.fail(...keys);
      await audit(db, req, 'login_failed', 'user', user?.id ?? null, null, { email: body.email });
      throw new HttpError(401, 'invalid_credentials');
    }
    limiter.reset(`e:${body.email}`);
    const token = await createSession(db, user.id);
    res.cookie(SESSION_COOKIE, token, sessionCookieOptions(opts.secureCookies));
    req.user = { id: user.id } as never;
    await audit(db, req, 'login', 'user', user.id, null);
    const me = await one(db, 'select id, email, name, title, role from users where id = $1', [user.id]);
    res.json({ user: me });
  });

  r.post('/auth/logout', async (req, res) => {
    if (req.sessionId) {
      await audit(db, req, 'logout', 'user', req.user!.id, null);
      await destroySession(db, req.sessionId);
    }
    res.clearCookie(SESSION_COOKIE, { path: '/' });
    res.json({ ok: true });
  });

  // Answers 200 either way, so a visitor who is not signed in gets no error in the console.
  r.get('/auth/me', (req, res) => {
    res.json({ user: req.user ?? null });
  });

  r.post('/auth/password', requireUser, async (req, res) => {
    const body = parse(z.object({ current: z.string().max(200), next: z.string().max(200) }), req.body);
    const row = await one<{ password_hash: string }>(db, 'select password_hash from users where id = $1', [req.user!.id]);
    if (!(await verifyPassword(body.current, row.password_hash))) throw new HttpError(400, 'wrong_password');
    const problem = passwordProblem(body.next);
    if (problem) throw new HttpError(400, problem);
    await db.query('update users set password_hash = $1, updated_at = now() where id = $2', [await hashPassword(body.next), req.user!.id]);
    // Sign out every other session of this user.
    await db.query('delete from sessions where user_id = $1 and id <> $2', [req.user!.id, req.sessionId]);
    await audit(db, req, 'update', 'user', req.user!.id, null, { field: 'password' });
    res.json({ ok: true });
  });

  return r;
}
