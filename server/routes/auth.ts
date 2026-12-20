import { Router } from 'express';
import { z } from 'zod';
import type { Db } from '../db.ts';
import {
  LoginLimiter, SESSION_COOKIE, createSession, destroySession, hashPassword, passwordProblem,
  requireLeader, requireUser, sessionCookieOptions, verifyPassword,
} from '../auth.ts';
import { HttpError, audit, one, param, parse, required, text } from '../http.ts';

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

  // ---- Staff (users). Everyone can list colleagues; only leaders manage them. ----

  r.get('/staff', requireUser, async (_req, res) => {
    res.json(await db.query(
      `select id, email, name, title, role, active from users order by active desc, name`,
    ));
  });

  const staffInput = z.object({
    email: z.email().max(200).transform((e) => e.toLowerCase()),
    name: required(120),
    title: text(120).default(''),
    role: z.enum(['leader', 'staff']),
    password: z.string().max(200),
  });

  r.post('/staff', requireLeader, async (req, res) => {
    const body = parse(staffInput, req.body);
    const problem = passwordProblem(body.password);
    if (problem) throw new HttpError(400, problem);
    const exists = await db.query('select 1 from users where lower(email) = $1', [body.email]);
    if (exists.length) throw new HttpError(409, 'email_taken');
    const [row] = await db.query<{ id: string }>(
      `insert into users(email, name, title, role, password_hash) values ($1,$2,$3,$4,$5) returning id`,
      [body.email, body.name, body.title, body.role, await hashPassword(body.password)],
    );
    await audit(db, req, 'create', 'user', row.id, null, { email: body.email, role: body.role });
    res.status(201).json(row);
  });

  r.patch('/staff/:id', requireLeader, async (req, res) => {
    const userId = param(req, 'id');
    const body = parse(staffInput.partial(), req.body);
    if (userId === req.user!.id && (body.role === 'staff' || (req.body as { active?: boolean }).active === false)) {
      throw new HttpError(400, 'cannot_demote_self');
    }
    const active = parse(z.boolean().optional(), (req.body as { active?: unknown }).active);
    if (body.password !== undefined) {
      const problem = passwordProblem(body.password);
      if (problem) throw new HttpError(400, problem);
    }
    await one(db, 'select id from users where id = $1', [userId]);
    await db.query(
      `update users set
         email = coalesce($2, email), name = coalesce($3, name), title = coalesce($4, title),
         role = coalesce($5, role), active = coalesce($6, active),
         password_hash = coalesce($7, password_hash), updated_at = now()
       where id = $1`,
      [userId, body.email ?? null, body.name ?? null, body.title ?? null, body.role ?? null, active ?? null,
        body.password ? await hashPassword(body.password) : null],
    );
    if (active === false || body.password) await db.query('delete from sessions where user_id = $1', [userId]);
    const changed = Object.keys(body).filter((k) => k !== 'password');
    if (active !== undefined) changed.push('active');
    if (body.password) changed.push('password');
    await audit(db, req, 'update', 'user', userId, null, { fields: changed });
    res.json({ ok: true });
  });

  return r;
}
