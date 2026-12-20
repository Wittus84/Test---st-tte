import { Router } from 'express';
import { z } from 'zod';
import type { Db } from '../db.ts';
import { hashPassword, passwordProblem, requireLeader, requireUser } from '../auth.ts';
import { HttpError, audit, one, param, parse, required, text } from '../http.ts';

/** Staff (users). The browser demo passes its own hashPassword, since it has no node:crypto. */
export function staffRoutes(db: Db, opts: { hashPassword: (password: string) => Promise<string> } = { hashPassword }) {
  const r = Router();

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
      [body.email, body.name, body.title, body.role, await opts.hashPassword(body.password)],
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
        body.password ? await opts.hashPassword(body.password) : null],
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
